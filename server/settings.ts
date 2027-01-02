// Settings an admin can change from the web; stored in the database and applied onto `config`
// at runtime, so the rest of the server just reads `config` as before.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { db } from './db.ts';
import { CONTAINER_DIR } from './containers.ts';
import { cleanScreens } from './screens.ts';
import { SKY_CITIES } from './skycities.ts';
import { localDate } from './util.ts';

db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

/**
 * "cdn.example.com" / "https://cdn.example.com/" → "https://cdn.example.com"; '' stays ''.
 * Throws a Korean message for anything that isn't a bare http(s) address or that is the site's own host.
 */
export function cleanCdnDomain(value: string): string {
  const s = value.trim();
  if (!s) return '';
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    throw new Error('CDN 주소가 올바르지 않아요. 예: https://cdn.example.com');
  }
  if (!/^https?:$/.test(u.protocol) || u.pathname !== '/' || u.search || u.hash || u.username || u.password) {
    throw new Error('CDN 주소는 https://cdn.example.com 처럼 주소만 넣어 주세요(뒤에 경로 없이).');
  }
  if (u.hostname === new URL(config.publicUrl).hostname) throw new Error('CDN 주소는 사이트 주소와 다른 도메인이어야 해요.');
  return u.origin;
}

/** Old installs set CDN_URL in the container; it becomes the starting value of the setting. */
function initialCdnDomain(): string {
  try {
    return process.env.CDN_URL ? cleanCdnDomain(process.env.CDN_URL) : '';
  } catch {
    return '';
  }
}

const defaults = {
  siteName: config.siteName,
  signupOpen: true,
  /** Big title on the login page; a line break splits it on wide screens. */
  loginTitle: '내 스토리지,\n어디서든.',
  /** Shown on the login page (empty = nothing). */
  loginNotice: '',
  /** The line under the site name on link preview cards (Discord, KakaoTalk...); '' = the built-in line. */
  previewText: '',
  /** The same for share links ('' = the built-in line). */
  previewShareText: '',
  trashDays: config.trashDays,
  cdnEnabled: config.cdnFolder !== '',
  cdnFolder: config.cdnFolder || 'CDN',
  /** Separate CDN address like https://cdn.example.com ('' = links use <PUBLIC_URL>/cdn/). */
  cdnDomain: initialCdnDomain(),
  /** CDN files also open at <PUBLIC_URL>/cdn/<path>. Can only be turned off while a CDN address is set. */
  cdnSitePath: true,
  maxUploadGB: Math.round(config.maxUploadSize / 1024 ** 3),
  /** Default expiry (days) preselected for new share links; 0 = no expiry. */
  shareDefaultDays: 7,
  /** Wrong passwords from one IP within the window → that IP is blocked until an admin lifts it. */
  loginMaxFailures: 4,
  loginFailWindowMinutes: 526_000,
  /** false = LAN / Tailscale addresses are never blocked (so the owner can't lock themselves out at home). */
  blockLan: false,
  /** Blocked IPs see nothing at all (not just the login). */
  blockWholeSite: false,
  /** Discord webhook for activity alerts ('' = off) and which groups of events to send. */
  discordWebhook: '',
  discordEvents: ['server', 'visit', 'fail', 'block', 'signup', 'write', 'share', 'admin'] as string[],
  /** Folder size caps in GB: { "사진": 500 }. Uploads that would go over are refused (for everyone). */
  folderQuotas: {} as Record<string, number>,
  /** Default speed limits in MB/s (0 = none): members' downloads / uploads, share-link visitors. */
  speedDownloadMBps: 0,
  speedUploadMBps: 0,
  speedShareMBps: 0,
  /** Also limit opening / playing (off: videos shouldn't stutter). */
  speedLimitViewing: false,
  /** Terms / privacy policy text ('' = the built-in draft), who runs the site, and the consent version. */
  legalTerms: '',
  legalPrivacy: '',
  legalOperator: '',
  legalContact: '',
  legalDate: '',
  legalVersion: 1,
  /** Members must agree (at signup, and again after a new version) before using the site. */
  legalRequired: true,
  /**
   * New members confirm their e-mail before the admin can approve them; members without one add it at login.
   * Always on with a real mail server; this value only counts in mail capture mode (see emailRequired).
   */
  emailVerification: true,
  /** Members must link their Discord account before using the site (only once DISCORD_CLIENT_ID/SECRET are set). */
  discordLinkRequired: true,
  /** Ask ghcr.io now and then whether a newer Aurora is out (only the 최고관리자 is told). */
  updateCheck: true,
  /** 화면 권한 of everyone who (and whose groups) have no choice of their own: the pages members don't get. */
  hiddenScreens: [] as string[],
  /** 드라이브 연결 (WebDAV) at /dav. */
  webdav: false,
  /** A copy of the database every day, and how many of them stay (0 = none are made). */
  backupKeep: 7,
  /** Told in Discord and the log when the disk is this full (percent; 0 = never). */
  diskAlertPercent: 90,
  /**
   * The sky banner follows this place: a key of SKY_CITIES, or 'custom' for skyName / skyLat / skyLon.
   * skyWeather: the server asks Open-Meteo (only the place's coordinates) for the weather there.
   */
  skyCity: 'seoul',
  skyName: '',
  skyLat: 37.5665,
  skyLon: 126.978,
  /** The custom place's time zone (IANA, from the place search); '' = work it out from the weather service. */
  skyTz: '',
  skyWeather: true,
  /** Each viewer sees the sky over where they are (device location, else their IP's city); off = everyone sees skyCity. */
  skyViewer: true,
};

export const WEBHOOK_RE = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
export const NOTIFY_GROUP_KEYS = ['server', 'visit', 'login', 'fail', 'block', 'signup', 'read', 'write', 'share', 'cdn', 'admin'];
export type Settings = typeof defaults;
export const SETTING_KEYS = Object.keys(defaults) as (keyof Settings)[];

let current: Settings = { ...defaults };

function apply(s: Settings): void {
  config.siteName = s.siteName;
  config.trashDays = s.trashDays;
  config.cdnFolder = s.cdnEnabled ? s.cdnFolder : '';
  config.cdnDomain = s.cdnDomain;
  config.cdnHost = s.cdnDomain ? new URL(s.cdnDomain).hostname : '';
  // Without a CDN address the site's /cdn/ is the only way in, so it can't be off then.
  config.cdnSitePath = s.cdnSitePath || !s.cdnDomain;
  // A newly picked CDN folder that isn't there yet is made, so its links work right away.
  if (config.cdnFolder) {
    try {
      fs.mkdirSync(path.join(config.filesRoot, config.cdnFolder), { recursive: true });
    } catch {
      /* files root not ready yet */
    }
  }
  config.maxUploadSize = s.maxUploadGB * 1024 ** 3;
}

export function loadSettings(): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const next: Settings = { ...defaults };
  for (const r of rows) {
    if (!(r.key in defaults)) continue;
    try {
      (next as Record<string, unknown>)[r.key] = JSON.parse(r.value);
    } catch {
      // ignore broken value
    }
  }
  current = next;
  if (!current.legalDate) {
    current.legalDate = localDate();
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('legalDate', ?)").run(JSON.stringify(current.legalDate));
  }
  apply(current);
  return current;
}

export const getSettings = (): Settings => current;

/** Validates and saves; throws Error with a Korean message on bad input. */
export function updateSettings(patch: Record<string, unknown>): Settings {
  const next: Settings = { ...current };
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
  const int = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);
  for (const [k, v] of Object.entries(patch)) {
    switch (k) {
      case 'siteName': {
        const s = str(v, 40);
        if (!s) throw new Error('사이트 이름을 입력해 주세요.');
        next.siteName = s;
        break;
      }
      case 'loginNotice':
        next.loginNotice = str(v, 300) ?? '';
        break;
      case 'previewText':
      case 'previewShareText':
        // One line: cards show it as a single paragraph.
        next[k] = (str(v, 200) ?? '').replace(/\s*[\r\n]+\s*/g, ' ');
        break;
      case 'loginTitle': {
        const s = str(v, 60);
        if (!s) throw new Error('로그인 화면 제목을 입력해 주세요.');
        next.loginTitle = s.replace(/\r\n?/g, '\n').split('\n').slice(0, 3).join('\n');
        break;
      }
      case 'signupOpen':
      case 'cdnEnabled':
      case 'blockLan':
      case 'blockWholeSite':
      case 'speedLimitViewing':
      case 'legalRequired':
      case 'emailVerification':
      case 'discordLinkRequired':
      case 'cdnSitePath':
      case 'updateCheck':
      case 'webdav':
      case 'skyWeather':
      case 'skyViewer':
        if (typeof v !== 'boolean') throw new Error('설정 값이 올바르지 않아요.');
        next[k] = v;
        break;
      case 'trashDays': {
        const n = int(v, 1, 365);
        if (n === null) throw new Error('휴지통 보관 기간은 1~365일이에요.');
        next.trashDays = n;
        break;
      }
      case 'backupKeep': {
        const n = int(v, 0, 90);
        if (n === null) throw new Error('자동 백업은 0~90개까지 남길 수 있어요.');
        next.backupKeep = n;
        break;
      }
      case 'diskAlertPercent': {
        const n = int(v, 0, 99);
        if (n === null) throw new Error('디스크 알림은 0~99% 로 정해 주세요. (0 = 끔)');
        next.diskAlertPercent = n;
        break;
      }
      case 'maxUploadGB': {
        const n = int(v, 1, 10_000);
        if (n === null) throw new Error('업로드 최대 크기는 1GB 이상이에요.');
        next.maxUploadGB = n;
        break;
      }
      case 'loginMaxFailures': {
        const n = int(v, 1, 1000);
        if (n === null) throw new Error('허용 횟수는 1 이상이에요.');
        next.loginMaxFailures = n;
        break;
      }
      case 'loginFailWindowMinutes': {
        const n = int(v, 1, 10_000_000);
        if (n === null) throw new Error('기간(분)이 올바르지 않아요.');
        next.loginFailWindowMinutes = n;
        break;
      }
      case 'discordWebhook': {
        const s = str(v, 300) ?? '';
        if (s && !WEBHOOK_RE.test(s)) throw new Error('디스코드 웹훅 주소가 아니에요. (https://discord.com/api/webhooks/… 형태)');
        next.discordWebhook = s;
        break;
      }
      case 'hiddenScreens': {
        const list = cleanScreens(v);
        if (!list) throw new Error('화면 목록이 올바르지 않아요.');
        next.hiddenScreens = list;
        break;
      }
      case 'discordEvents': {
        if (!Array.isArray(v) || v.some((x) => !NOTIFY_GROUP_KEYS.includes(x as string))) throw new Error('알림 종류가 올바르지 않아요.');
        next.discordEvents = [...new Set(v as string[])];
        break;
      }
      case 'legalTerms':
      case 'legalPrivacy': {
        if (typeof v !== 'string' || v.length > 50_000) throw new Error('약관이 너무 길어요.');
        next[k] = v.replace(/\r\n?/g, '\n').trim();
        break;
      }
      case 'legalOperator':
      case 'legalContact':
        next[k] = str(v, 100) ?? '';
        break;
      case 'legalVersion':
        break; // read-only: changed only by bumpLegalVersion
      case 'legalDate': {
        // 시행일, shown as {{date}}. Set by hand, or moved to today by "다시 동의 받기".
        if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new Error('시행일을 날짜로 골라 주세요.');
        next.legalDate = v;
        break;
      }
      case 'bumpLegalVersion':
        // Saving with "다시 동의 받기": members agree again at their next visit.
        if (v === true) {
          next.legalVersion = current.legalVersion + 1;
          // Today, unless the date was picked by hand in the same save.
          if (patch.legalDate === undefined || patch.legalDate === current.legalDate) next.legalDate = localDate();
        }
        break;
      case 'speedDownloadMBps':
      case 'speedUploadMBps':
      case 'speedShareMBps': {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100_000) throw new Error('속도는 0 이상의 MB/s 로 적어 주세요. (0 = 제한 없음)');
        next[k] = Math.round(v * 100) / 100;
        break;
      }
      case 'folderQuotas': {
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('폴더 용량 제한이 올바르지 않아요.');
        const out: Record<string, number> = {};
        for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
          const path = k.split('/').filter(Boolean).join('/');
          if (!path || path.split('/').some((p) => p === '.' || p === '..')) throw new Error('폴더 이름이 올바르지 않아요.');
          if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > 1_000_000) throw new Error(`'${path}' 용량은 0보다 큰 GB 로 적어 주세요.`);
          out[path] = n;
        }
        next.folderQuotas = out;
        break;
      }
      case 'skyCity':
        if (typeof v !== 'string' || (v !== 'custom' && !Object.hasOwn(SKY_CITIES, v))) throw new Error('하늘 배너 위치가 올바르지 않아요.');
        next.skyCity = v;
        break;
      case 'skyName':
        next.skyName = str(v, 40) ?? '';
        break;
      case 'skyTz': {
        const tz = str(v, 64) ?? '';
        if (tz) {
          try {
            if (!/^[A-Za-z0-9_+\-/]+$/.test(tz)) throw new Error();
            new Intl.DateTimeFormat('en', { timeZone: tz });
          } catch {
            throw new Error('시간대가 올바르지 않아요.');
          }
        }
        next.skyTz = tz;
        break;
      }
      case 'skyLat':
      case 'skyLon': {
        const lim = k === 'skyLat' ? 90 : 180;
        if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > lim) throw new Error(k === 'skyLat' ? '위도는 -90 ~ 90 사이 숫자예요.' : '경도는 -180 ~ 180 사이 숫자예요.');
        next[k] = Math.round(v * 10_000) / 10_000;
        break;
      }
      case 'shareDefaultDays': {
        const n = int(v, 0, 3650);
        if (n === null) throw new Error('공유 기본 기간이 올바르지 않아요.');
        next.shareDefaultDays = n;
        break;
      }
      case 'cdnDomain':
        if (typeof v !== 'string') throw new Error('설정 값이 올바르지 않아요.');
        next.cdnDomain = cleanCdnDomain(v.slice(0, 200));
        break;
      case 'cdnFolder': {
        const s = str(v, 100);
        if (!s || /[/\\]|^\.|\.\./.test(s)) throw new Error('CDN 폴더는 최상위 폴더 이름 하나여야 해요.');
        // Everything in it is public: never the members' private 컨테이너 or a NAS system folder.
        if (s === CONTAINER_DIR || /^[@#]/.test(s)) throw new Error(`'${s}' 폴더는 CDN 으로 쓸 수 없어요.`);
        next.cdnFolder = s;
        break;
      }
      default:
        throw new Error('모르는 설정이에요.');
    }
  }
  const ins = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const k of SETTING_KEYS) if (!same(next[k], defaults[k]) || !same(current[k], next[k])) ins.run(k, JSON.stringify(next[k]));
  current = next;
  apply(current);
  return current;
}

loadSettings();
