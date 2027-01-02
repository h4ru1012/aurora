// Admin "관리" API: system status, settings, sessions, maintenance.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { currentUser, FailureLimiter, purgeExpiredSessions, requireAdmin, sessionToken, verifyPassword } from '../auth.ts';
import { appVersion as version, config } from '../config.ts';
import { db, topAdminId } from '../db.ts';
import { internalPath } from '../files.ts';
import { bumpGrants } from '../groups.ts';
import { newZip, purgeOldTrash } from '../ops.ts';
import { headOnly } from '../serve.ts';
import { cleanCdnDomain, getSettings, updateSettings } from '../settings.ts';
import { SKY_CITIES } from '../skycities.ts';
import { contentDisposition, fail, localDate, randomId, sha256 } from '../util.ts';
import { DOWNLOAD_BYTES, DOWNLOADS, wipeActivity } from '../limits.ts';
import { invalidateUsage } from './fs.ts';
import { activeShares } from './share.ts';
import { purgeStaleUploads } from './upload.ts';
import { audit } from '../audit.ts';
import { listBlocks, unblock } from '../blocks.ts';
import { settingChange } from '../settinglabels.ts';
import { sendTest } from '../notify.ts';
import { DEFAULT_PRIVACY, DEFAULT_TERMS } from '../legal.ts';
import { mailError, mailInfo, sendMail, testMail } from '../mail.ts';
import { redirectUri } from '../discord.ts';
import { cdnBase } from './cdn.ts';
import { updateInfo } from '../update.ts';
import { autoBackups } from '../upkeep.ts';

const startedAt = Date.now();

// ------------------------------------------------------------ backup
/** One-time links to a backup copy just made (5 minutes each). */
const backups = new Map<string, { file: string; expires: number }>();
/** 유지보수 buttons, as the log names them. (Wiping the log writes its own line afterwards.) */
const MAINTENANCE: Record<string, string> = { thumbs: '썸네일 캐시 비우기', cleanup: '지금 정리하기', usage: '저장 공간 다시 계산', vacuum: '데이터베이스 정리' };
const backupTries = new FailureLimiter(5, 15 * 60_000);
const BACKUP_PREFIX = 'backup-';

/** Copies left behind (a link never opened, a stop in between): gone after 10 minutes. */
function dropOldBackups(): void {
  const now = Date.now();
  for (const [k, v] of backups) if (v.expires < now) backups.delete(k);
  let names: string[] = [];
  try {
    names = fs.readdirSync(config.dataDir);
  } catch {
    return;
  }
  for (const n of names) {
    if (!n.startsWith(BACKUP_PREFIX) || !n.endsWith('.db')) continue;
    const p = path.join(config.dataDir, n);
    try {
      if (now - fs.statSync(p).mtimeMs > 10 * 60_000 && ![...backups.values()].some((b) => b.file === p)) fs.rmSync(p, { force: true });
    } catch {
      // gone already
    }
  }
}

const RESTORE_GUIDE = `Aurora 백업 (${'{{date}}'}, 버전 ${'{{version}}'})

이 zip 에 든 것
- aurora.db: 회원·권한·공유 링크·설정·활동 기록 등 Aurora 의 모든 정보예요.
  비밀번호는 원래 글자가 아닌 해시로만 들어 있지만, 메일 주소 같은 개인정보가 있으니 안전한 곳에 두세요.
- 실제 파일(사진·영상 등)은 들어 있지 않아요. NAS 의 백업 기능(예: 시놀로지 Hyper Backup)으로 따로 지켜 주세요.
- 데이터 폴더의 backups 에는 매일 자동으로 만든 같은 파일(aurora-날짜.db)이 있어요. 그걸 aurora.db 로 이름을 바꿔서 되살려도 돼요.
- 썸네일은 없어도 돼요. 다시 볼 때 새로 만들어요.

되살리는 방법
1. Aurora 를 멈춰요. (Docker: docker stop aurora, 시놀로지: Container Manager 에서 정지)
2. 데이터 폴더(DATA_DIR, Docker 예시에서는 ./db)에 있는 aurora.db, aurora.db-wal, aurora.db-shm 을 다른 곳으로 옮겨 둬요.
3. 이 zip 의 aurora.db 를 그 폴더에 넣어요.
4. Aurora 를 다시 켜요. 더 새 버전의 Aurora 로 켜도 돼요(데이터베이스는 켜질 때 알아서 맞춰져요).
`;


const CDN_KEYS = ['cdnEnabled', 'cdnFolder', 'cdnDomain', 'cdnSitePath'] as const;
/** Would this settings patch change anything about the CDN? (Values compared the way they would be saved.) */
function cdnChange(patch: Record<string, unknown>): boolean {
  const now = getSettings();
  return CDN_KEYS.some((k) => {
    if (!(k in patch)) return false;
    let v = patch[k];
    try {
      if (k === 'cdnDomain' && typeof v === 'string') v = cleanCdnDomain(v.slice(0, 200));
      if (k === 'cdnFolder' && typeof v === 'string') v = v.trim().slice(0, 100);
    } catch {
      return true; // not even a valid value: a change (and refused)
    }
    return JSON.stringify(v) !== JSON.stringify(now[k]);
  });
}

/** ffmpeg/ffprobe present? Checked once (it doesn't change while running). */
let tools: { ffmpeg: string | null; ffprobe: string | null } | null = null;
function toolVersions() {
  if (tools) return tools;
  const v = (cmd: string) => {
    const r = spawnSync(cmd, ['-version'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    return r.status === 0 ? (/version (\S+)/.exec(r.stdout)?.[1] ?? '있음') : null;
  };
  const probe = config.ffmpegPath === 'ffmpeg' ? 'ffprobe' : config.ffmpegPath.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
  tools = { ffmpeg: v(config.ffmpegPath), ffprobe: v(probe) };
  return tools;
}

/** How much is in a folder, looked at without holding up everyone else. */
async function dirBytes(dir: string): Promise<{ bytes: number; files: number }> {
  const sum = { bytes: 0, files: 0 };
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = entries.filter((e) => e.isFile());
  while (files.length) {
    const sizes = await Promise.all(files.splice(-32).map((e) => fs.promises.stat(path.join(dir, e.name)).then((st) => st.size, () => null)));
    for (const n of sizes) if (n !== null) ((sum.bytes += n), sum.files++);
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const inner = await dirBytes(path.join(dir, e.name));
    sum.bytes += inner.bytes;
    sum.files += inner.files;
  }
  return sum;
}

const THUMBS = path.join(config.dataDir, 'thumbs');
/** Kept for ten minutes: the page asks every half a minute, and there may be tens of thousands. */
let thumbs: { at: number; size: ReturnType<typeof dirBytes> } | null = null;
const thumbsSize = () => (thumbs && Date.now() - thumbs.at < 600_000 ? thumbs : (thumbs = { at: Date.now(), size: dirBytes(THUMBS) })).size;

const fileSize = (p: string) => {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
};

export async function systemRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAdmin);

  app.get('/api/admin/system', async () => {
    const one = (sql: string, ...a: number[]) => (db.prepare(sql).get(...a) as { n: number }).n;
    const disk = fs.statfsSync(config.filesRoot);
    const dbFile = path.join(config.dataDir, 'aurora.db');
    const uploadsDir = internalPath('uploads');
    let uploadsActive = 0;
    try {
      uploadsActive = fs.readdirSync(uploadsDir).filter((f) => f.endsWith('.json')).length;
    } catch {
      // none
    }
    const mem = process.memoryUsage();
    return {
      version,
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      startedAt,
      uptime: Date.now() - startedAt,
      memory: mem.rss,
      tools: toolVersions(),
      publicUrl: config.publicUrl,
      cdnUrl: cdnBase(),
      paths: { files: config.filesRoot, data: config.dataDir },
      disk: { total: disk.blocks * disk.bsize, free: disk.bavail * disk.bsize },
      db: { bytes: fileSize(dbFile) + fileSize(`${dbFile}-wal`) },
      backups: autoBackups().map(({ name, size, at }) => ({ name, size, at })),
      thumbs: await thumbsSize(),
      counts: {
        users: one("SELECT COUNT(*) AS n FROM users WHERE status = 'active'"),
        pending: one("SELECT COUNT(*) AS n FROM users WHERE status = 'pending'"),
        disabled: one("SELECT COUNT(*) AS n FROM users WHERE status = 'disabled'"),
        sessions: one('SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ?', Date.now()),
        shares: activeShares(),
        trash: one('SELECT COUNT(*) AS n FROM trash'),
        trashBytes: one('SELECT COALESCE(SUM(size), 0) AS n FROM trash'),
        invites: one('SELECT COUNT(*) AS n FROM invites WHERE uses < max_uses AND (expires_at IS NULL OR expires_at > ?)', Date.now()),
        uploadsActive,
      },
      week: db
        .prepare(
          `SELECT date(at / 1000, 'unixepoch', 'localtime') AS day,
                  SUM(action IN ${DOWNLOADS}) AS downloads, SUM(action = 'upload') AS uploads,
                  COALESCE(SUM(CASE WHEN action IN ${DOWNLOAD_BYTES} THEN bytes END), 0) AS downBytes,
                  COALESCE(SUM(CASE WHEN action = 'upload' THEN bytes END), 0) AS upBytes
           FROM activity WHERE at > ? GROUP BY day ORDER BY day`,
        )
        .all(Date.now() - 7 * 86_400_000),
    };
  });

  app.get('/api/admin/settings', async () => ({
    settings: getSettings(),
    // Places the sky banner can follow, in the order the menu shows them.
    skyCities: Object.entries(SKY_CITIES).map(([key, c]) => ({ key, name: c.name })),
    defaults: { legalTerms: DEFAULT_TERMS, legalPrivacy: DEFAULT_PRIVACY },
    // What the site got from the container for 디스코드 연결 (whether each value arrived, never the values),
    // and the exact address to register as the Discord app's redirect.
    publicUrl: config.publicUrl,
    discord: { clientId: !!config.discordClientId, clientSecret: !!config.discordClientSecret, redirectUri: redirectUri(), publicUrlSet: !!process.env.PUBLIC_URL },
  }));

  app.get('/api/admin/mail', async () => mailInfo());

  // 백업: a consistent copy of the database (VACUUM INTO, safe while the site runs), for the 최고관리자 only,
  // who types their password again (it holds every member's e-mail and password hash). POST makes it, GET fetches once.
  app.post<{ Body: { password?: unknown } }>('/api/admin/backup', async (req, reply) => {
    const me = currentUser(req)!;
    if (me.id !== topAdminId()) return fail(reply, 403, '백업은 최고관리자만 받을 수 있어요.');
    const key = `u${me.id}`;
    if (backupTries.isBlocked(key)) return fail(reply, 429, '비밀번호를 여러 번 틀렸어요. 15분 뒤에 다시 해 주세요.');
    if (typeof req.body?.password !== 'string' || !verifyPassword(req.body.password, me.password_hash)) {
      backupTries.recordFailure(key);
      return fail(reply, 400, '비밀번호가 맞지 않아요.');
    }
    dropOldBackups();
    const token = randomId(24);
    const file = path.join(config.dataDir, `${BACKUP_PREFIX}${token}.db`);
    db.prepare('VACUUM INTO ?').run(file);
    backups.set(token, { file, expires: Date.now() + 5 * 60_000 });
    audit(req, 'backup', { detail: `데이터베이스 ${Math.round(fs.statSync(file).size / 1024)} KB` });
    return { url: `/api/admin/backup/${token}` };
  });
  app.get<{ Params: { token: string } }>('/api/admin/backup/:token', async (req, reply) => {
    const b = backups.get(req.params.token);
    if (!b || b.expires < Date.now() || currentUser(req)!.id !== topAdminId()) return fail(reply, 404, '백업 링크가 만료됐어요. 다시 받아 주세요.');
    if (req.method === 'HEAD') return headOnly(reply, 'application/zip'); // only asking: the link stays good
    backups.delete(req.params.token);
    const st = fs.statSync(b.file, { throwIfNoEntry: false });
    if (!st) return fail(reply, 404, '백업 링크가 만료됐어요. 다시 받아 주세요.');
    const { zip, out, addFile } = newZip();
    addFile(b.file, 'aurora.db', st, true);
    zip.addBuffer(Buffer.from(RESTORE_GUIDE.replace('{{date}}', localDate()).replace('{{version}}', version)), '되살리는 방법.txt');
    zip.end();
    // The copy is only for this download.
    out.on('close', () => fs.rm(b.file, { force: true }, () => {}));
    reply.header('content-disposition', contentDisposition('attachment', `aurora-backup-${localDate()}.zip`));
    reply.header('cache-control', 'no-store');
    return reply.type('application/zip').send(out);
  });

  // 새 버전 알림: only the 최고관리자 (the one who runs the server and can update it).
  app.get<{ Querystring: { fresh?: string } }>('/api/admin/update', async (req, reply) => {
    if (currentUser(req)!.id !== topAdminId()) return fail(reply, 403, '최고관리자만 볼 수 있어요.');
    return updateInfo(req.query.fresh === '1');
  });

  app.post<{ Body: { to?: unknown } }>('/api/admin/mail/test', async (req, reply) => {
    const me = currentUser(req)!;
    const to = typeof req.body?.to === 'string' && req.body.to.trim() ? req.body.to.trim() : me.email;
    if (!to) return fail(reply, 400, '받을 주소를 넣어 주세요.');
    try {
      await sendMail(to, '메일 설정 테스트', testMail(me.name));
      return { ok: true, message: `${to} 로 보냈어요. 받은편지함(또는 스팸함)을 확인해 보세요.` };
    } catch (err) {
      return { ok: false, message: mailError(err) };
    }
  });

  app.get('/api/admin/blocks', async () => ({ blocks: listBlocks() }));

  app.delete<{ Params: { ip: string } }>('/api/admin/blocks/:ip', async (req, reply) => {
    if (!unblock(req.params.ip)) return fail(reply, 404, '차단된 IP·기기가 아니에요.');
    audit(req, 'ip-unblock', { detail: req.params.ip });
    return { ok: true };
  });

  app.post<{ Body: { webhook?: unknown } }>('/api/admin/notify/test', async (req) => {
    const url = typeof req.body?.webhook === 'string' && req.body.webhook ? req.body.webhook.trim() : getSettings().discordWebhook;
    const me = currentUser(req)!;
    return sendTest(url, `${me.name} (@${me.username})`);
  });

  app.patch<{ Body: Record<string, unknown> }>('/api/admin/settings', async (req, reply) => {
    // The public (CDN) folder makes everything in it open to anyone: only the 최고관리자 picks it or turns it on.
    // Other admins may still save the rest of the page (the CDN values come along unchanged).
    if (currentUser(req)!.id !== topAdminId() && cdnChange(req.body ?? {})) {
      return fail(reply, 403, '공개(CDN) 설정은 최고관리자만 바꿀 수 있어요.');
    }
    try {
      if (req.body?.emailVerification === true && !getSettings().emailVerification && !mailInfo().configured) {
        return fail(reply, 400, '메일 서버가 설정되지 않아서 켤 수 없어요. NAS 컨테이너에 SMTP 설정을 먼저 넣어 주세요.');
      }
      const before = getSettings();
      const after = updateSettings(req.body ?? {});
      const changed = (Object.keys(after) as (keyof typeof after)[]).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      if (changed.includes('hiddenScreens')) bumpGrants(); // (the 컨테이너 comes and goes with its page)
      if (changed.length) audit(req, 'settings', { detail: changed.map((k) => settingChange(k, before[k], after[k])).join(' · ') });
      return { settings: after };
    } catch (err) {
      return fail(reply, 400, (err as Error).message);
    }
  });

  // Logged-in devices. The id is a short prefix of the token hash (never the token).
  app.get('/api/admin/sessions', async (req) => {
    const tok = sessionToken(req);
    const mine = tok ? sha256(tok) : '';
    const rows = db
      .prepare(
        `SELECT s.token_hash, s.created_at, s.expires_at, s.ip, s.country, s.ua, s.last_seen_at, u.id AS user_id, u.username, u.name, u.role
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.expires_at > ? ORDER BY COALESCE(s.last_seen_at, s.created_at) DESC`,
      )
      .all(Date.now()) as {
      token_hash: string; created_at: number; expires_at: number; ip: string | null; country: string | null; ua: string | null;
      last_seen_at: number | null; user_id: number; username: string; name: string; role: string;
    }[];
    return {
      sessions: rows.map((r) => ({
        id: r.token_hash.slice(0, 16),
        userId: r.user_id,
        username: r.username,
        name: r.name,
        role: r.role,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        lastSeenAt: r.last_seen_at ?? r.created_at,
        ip: r.ip,
        country: r.country,
        ua: r.ua,
        current: r.token_hash === mine,
      })),
    };
  });

  app.delete<{ Params: { id: string } }>('/api/admin/sessions/:id', async (req, reply) => {
    if (!/^[0-9a-f]{16}$/.test(req.params.id)) return fail(reply, 400, '세션이 올바르지 않아요.');
    const s = db
      .prepare('SELECT u.id, u.name, u.username, s.ip FROM sessions s JOIN users u ON u.id = s.user_id WHERE substr(s.token_hash, 1, 16) = ?')
      .get(req.params.id) as { id: number; name: string; username: string; ip: string | null } | undefined;
    // The 최고관리자's devices are theirs to log out, like everything else about that account.
    const top = topAdminId();
    if (s && s.id === top && currentUser(req)!.id !== top) return fail(reply, 403, '최고관리자의 기기는 최고관리자만 로그아웃시킬 수 있어요.');
    db.prepare('DELETE FROM sessions WHERE substr(token_hash, 1, 16) = ?').run(req.params.id);
    if (s) audit(req, 'session-end', { detail: `${s.name} (@${s.username})${s.ip ? ` · ${s.ip}` : ''}` });
    return { ok: true };
  });

  /** Log out everyone except me. */
  app.post('/api/admin/sessions/revoke-others', async (req) => {
    const tok = sessionToken(req);
    const mine = tok ? sha256(tok) : '';
    const top = topAdminId();
    // Everyone but me, and but the 최고관리자 unless that is me.
    const r =
      top === null || currentUser(req)!.id === top
        ? db.prepare('DELETE FROM sessions WHERE token_hash != ?').run(mine)
        : db.prepare('DELETE FROM sessions WHERE token_hash != ? AND user_id != ?').run(mine, top);
    audit(req, 'session-end-all', { detail: `${r.changes}개 기기` });
    return { removed: Number(r.changes) };
  });

  app.post<{ Body: { action?: unknown } }>('/api/admin/maintenance', async (req, reply) => {
    const me = currentUser(req)!;
    // Wiping the log would let an admin hide what they did, so only the 최고관리자 may.
    if (req.body?.action === 'activity' && me.id !== topAdminId()) return fail(reply, 403, '활동 기록은 최고관리자만 지울 수 있어요.');
    const what = typeof req.body?.action === 'string' && Object.hasOwn(MAINTENANCE, req.body.action) ? MAINTENANCE[req.body.action] : null;
    if (what) audit(req, 'maintenance', { detail: what });
    switch (req.body?.action) {
      case 'thumbs': {
        const before = await dirBytes(THUMBS);
        fs.rmSync(THUMBS, { recursive: true, force: true });
        fs.mkdirSync(THUMBS, { recursive: true });
        thumbs = null;
        return { message: `썸네일 ${before.files}개를 지웠어요. 다시 볼 때 새로 만들어요.` };
      }
      case 'cleanup': {
        purgeExpiredSessions();
        const trash = await purgeOldTrash();
        const uploads = purgeStaleUploads();
        const shares = Number(db.prepare('DELETE FROM shares WHERE expires_at IS NOT NULL AND expires_at < ?').run(Date.now()).changes);
        const invites = Number(db.prepare('DELETE FROM invites WHERE uses >= max_uses OR (expires_at IS NOT NULL AND expires_at < ?)').run(Date.now()).changes);
        return { message: `정리했어요: 휴지통 ${trash}개, 멈춘 업로드 ${uploads}개, 만료 링크 ${shares}개, 끝난 초대 코드 ${invites}개` };
      }
      case 'usage':
        invalidateUsage();
        return { message: '저장 공간을 다시 계산하고 있어요. 잠시 뒤에 반영돼요.' };
      case 'vacuum': {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM;');
        return { message: '데이터베이스를 정리했어요.' };
      }
      case 'activity': {
        const gone = wipeActivity();
        audit(req, 'clear-log', { detail: `${gone}개` }); // the first line of the new log: who, when, from where
        return { message: `활동 기록 ${gone}개를 지웠어요.` };
      }
      default:
        return fail(reply, 400, '모르는 작업이에요.');
    }
  });
}
