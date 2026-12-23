// Things the site does for itself every day: a copy of the database, and a word when the disk is getting full.
import fs from 'node:fs';
import path from 'node:path';
import { audit } from './audit.ts';
import { config } from './config.ts';
import { db } from './db.ts';
import { getSettings } from './settings.ts';
import { localDate } from './util.ts';

export const BACKUPS = path.join(config.dataDir, 'backups');
const NAME = /^aurora-\d{4}-\d{2}-\d{2}\.db$/;

export interface AutoBackup {
  name: string;
  size: number;
  at: number;
}
/** The daily copies, newest first. */
export function autoBackups(): AutoBackup[] {
  let names: string[];
  try {
    names = fs.readdirSync(BACKUPS).filter((n) => NAME.test(n));
  } catch {
    return [];
  }
  return names
    .sort()
    .reverse()
    .map((name) => {
      const st = fs.statSync(path.join(BACKUPS, name));
      return { name, size: st.size, at: st.mtimeMs };
    });
}

/** Today's copy if there is none yet, then only as many as the settings keep (0 = none are made; old ones stay). */
export function dailyBackup(): string | null {
  const keep = getSettings().backupKeep;
  if (!keep) return null;
  const name = `aurora-${localDate()}.db`;
  const file = path.join(BACKUPS, name);
  if (fs.existsSync(file)) return null;
  fs.mkdirSync(BACKUPS, { recursive: true });
  // Under another name until it is whole.
  const tmp = `${file}.tmp`;
  fs.rmSync(tmp, { force: true });
  try {
    db.prepare('VACUUM INTO ?').run(tmp);
  } catch (err) {
    fs.rmSync(tmp, { force: true }); // half a copy is no use, and takes room
    throw err;
  }
  fs.renameSync(tmp, file);
  for (const old of autoBackups().slice(keep)) fs.rmSync(path.join(BACKUPS, old.name), { force: true });
  return name;
}

const GB = 1024 ** 3;
/** Told once when it gets full, again only after there was room in between (or a week later). */
export function checkDisk(disk = fs.statfsSync(config.filesRoot)): boolean {
  const limit = getSettings().diskAlertPercent;
  if (!limit) return false;
  const total = disk.blocks * disk.bsize;
  const free = disk.bavail * disk.bsize;
  const used = total ? 100 * (1 - free / total) : 0;
  const last = db.prepare("SELECT action FROM activity WHERE action IN ('disk-low', 'disk-ok') AND at > ? ORDER BY id DESC LIMIT 1").get(Date.now() - 7 * 86_400_000) as { action: string } | undefined;
  const text = `${used.toFixed(1)}% 사용 · ${(free / GB).toFixed(1)} GB 남음`;
  if (used >= limit && last?.action !== 'disk-low') {
    audit(null, 'disk-low', { detail: `${text}. 휴지통을 비우거나 큰 파일을 정리해 주세요.` });
    return true;
  }
  // A little below the line, so it doesn't go back and forth.
  if (used < limit - 1 && last?.action === 'disk-low') audit(null, 'disk-ok', { detail: text });
  return false;
}
