import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';

export type Role = 'admin' | 'user';

/** What a member may do inside one folder (admins may do everything everywhere). */
export const PERMS = ['list', 'open', 'download', 'zip', 'upload', 'mkdir', 'rename', 'move', 'delete', 'share'] as const;
export type Perm = (typeof PERMS)[number];
/** The changes "본인 것만" (ownOnly) applies to. */
export type ChangePerm = 'rename' | 'move' | 'delete';
/**
 * One folder a member was given, with what they may do there.
 * ownOnly: rename/move/delete only their own files. until: the grant stops working then (null = no end).
 */
export interface Grant {
  path: string;
  perms: Perm[];
  ownOnly: boolean;
  until?: number | null;
}

/** Permissions as stored or sent: unknown ones dropped, and the old single 'edit' becomes 새 폴더 + 이름 바꾸기 + 옮기기. */
export function normalizePerms(list: unknown): Perm[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const p of list) {
    if (p === 'edit') ['mkdir', 'rename', 'move'].forEach((x) => out.add(x));
    else if (typeof p === 'string') out.add(p);
  }
  return PERMS.filter((p) => out.has(p));
}

/** A grant whose end date has passed does nothing. */
export const grantLive = (g: Grant, now = Date.now()) => !g.until || g.until > now;
/** What members got before permissions were split up (and what invite codes give). */
export const DEFAULT_PERMS: Perm[] = ['list', 'open', 'download', 'zip'];
export type UserStatus = 'pending' | 'active' | 'disabled';

export interface User {
  id: number;
  username: string;
  name: string;
  password_hash: string;
  role: Role;
  status: UserStatus;
  created_at: number;
  last_seen_at: number | null;
  invite_code: string | null;
  download_daily: number | null;
  upload_quota: number | null;
  /** 컨테이너 size cap in bytes: NULL = default (16GB), 0 = no limit. */
  container_quota: number | null;
  /** 1 on the one 최고관리자 account (see topAdminId). */
  top: number;
  speed_down: number | null;
  speed_up: number | null;
  /** 화면 권한: pages hidden from this member (JSON list); null = as their groups or everyone have it. */
  hidden_screens: string | null;
  terms_version: number | null;
  terms_agreed_at: number | null;
  email: string | null;
  email_verified_at: number | null;
  /** Linked Discord account: its id, @handle, display name, and when it was linked. */
  discord_id: string | null;
  discord_name: string | null;
  discord_display: string | null;
  discord_linked_at: number | null;
  /** 2단계 인증: the secret (base32), when it was turned on, the last code step used, hashes of unused recovery codes (JSON). */
  totp_secret: string | null;
  totp_on_at: number | null;
  totp_last_step: number | null;
  totp_recovery: string | null;
  login_mail: number;
}

export interface Invite {
  code: string;
  created_by: number;
  created_at: number;
  expires_at: number | null;
  max_uses: number;
  uses: number;
  /** JSON array of folder paths new members get. */
  folders: string;
  /** JSON array of group ids new members join. */
  groups: string;
}

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.filesRoot, { recursive: true });

// Renamed from "alpha": move an existing database and the hidden folder over on first start.
const DB_FILE = path.join(config.dataDir, 'aurora.db');
const LEGACY_DB = path.join(config.dataDir, 'alpha.db');
if (!fs.existsSync(DB_FILE) && fs.existsSync(LEGACY_DB)) {
  for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(LEGACY_DB + ext)) fs.renameSync(LEGACY_DB + ext, DB_FILE + ext);
}
const LEGACY_DIR = path.join(config.filesRoot, '.alpha');
const INTERNAL = path.join(config.filesRoot, '.aurora');
if (!fs.existsSync(INTERNAL) && fs.existsSync(LEGACY_DIR)) fs.renameSync(LEGACY_DIR, INTERNAL);

export const db = new DatabaseSync(DB_FILE);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user',
    status        TEXT NOT NULL DEFAULT 'pending',
    created_at    INTEGER NOT NULL,
    last_seen_at  INTEGER
  );

  -- Top-level folders a member may see (admins see everything).
  CREATE TABLE IF NOT EXISTS user_folders (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    path    TEXT NOT NULL,
    PRIMARY KEY (user_id, path)
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS invites (
    code       TEXT PRIMARY KEY,
    created_by INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    max_uses   INTEGER NOT NULL DEFAULT 1,
    uses       INTEGER NOT NULL DEFAULT 0,
    folders    TEXT NOT NULL DEFAULT '[]'
  );

  -- Who downloaded/uploaded/deleted what (for the admin dashboard).
  CREATE TABLE IF NOT EXISTS activity (
    id      INTEGER PRIMARY KEY,
    user_id INTEGER,
    action  TEXT NOT NULL,
    path    TEXT NOT NULL,
    bytes   INTEGER NOT NULL DEFAULT 0,
    at      INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS activity_at ON activity(at);

  -- Deleted files waiting in the trash (moved under <filesRoot>/.aurora/trash).
  CREATE TABLE IF NOT EXISTS trash (
    id            TEXT PRIMARY KEY,
    original_path TEXT NOT NULL,
    name          TEXT NOT NULL,
    is_dir        INTEGER NOT NULL,
    size          INTEGER NOT NULL DEFAULT 0,
    deleted_by    INTEGER,
    deleted_at    INTEGER NOT NULL
  );

  -- Public links: /s/<id> (file or folder), optional expiry and password.
  CREATE TABLE IF NOT EXISTS shares (
    id            TEXT PRIMARY KEY,
    path          TEXT NOT NULL,
    is_dir        INTEGER NOT NULL,
    created_by    INTEGER,
    created_at    INTEGER NOT NULL,
    expires_at    INTEGER,
    password_hash TEXT,
    downloads     INTEGER NOT NULL DEFAULT 0
  );

  -- Sidebar "즐겨찾는 폴더".
  CREATE TABLE IF NOT EXISTS favorites (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    path    TEXT NOT NULL,
    color   TEXT NOT NULL DEFAULT 'violet',
    PRIMARY KEY (user_id, path)
  );

  -- A folder's icon picked by hand (no row = guessed from its name). Follows renames and moves.
  CREATE TABLE IF NOT EXISTS folder_icons (
    path TEXT PRIMARY KEY,
    icon TEXT NOT NULL
  );

  -- Who signed up with which invite code (kept even if that account is later rejected).
  CREATE TABLE IF NOT EXISTS invite_uses (
    code     TEXT NOT NULL,
    user_id  INTEGER,
    username TEXT NOT NULL,
    name     TEXT NOT NULL,
    used_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS invite_uses_code ON invite_uses(code);
`);

/** Adds a column to an existing table (databases made by older versions). */
export function addColumn(table: string, column: string, type: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn('users', 'invite_code', 'TEXT');
addColumn('invites', 'groups', "TEXT NOT NULL DEFAULT '[]'");
// Limits per member (NULL = no limit): bytes per day to download, total bytes they may have uploaded.
addColumn('users', 'download_daily', 'INTEGER');
addColumn('users', 'upload_quota', 'INTEGER');
addColumn('users', 'container_quota', 'INTEGER');
addColumn('users', 'top', 'INTEGER NOT NULL DEFAULT 0');
// Accounts that left (withdrew) or were deleted by an admin: the same username can't sign up again.
// email = fingerprint (sha256) of their address: it may sign up again under another id, and the admin is told.
// A signup that was only rejected is not kept here.
db.exec(`CREATE TABLE IF NOT EXISTS gone_accounts (
  username TEXT PRIMARY KEY COLLATE NOCASE,
  email    TEXT,
  how      TEXT NOT NULL,
  at       INTEGER NOT NULL
)`);

/**
 * 최고관리자 (top admin): the one account that owns the site. There is always exactly one.
 *  - It is the account made in the first-run setup (on older installs: the oldest admin).
 *  - Other admins cannot change, suspend or delete it, or reset its password.
 *  - Only the 최고관리자 makes someone an admin or takes that away, and only they can hand the seat to another admin.
 *  - Its 컨테이너 has no size cap unless one is set on purpose.
 * Everything else an admin can do, every admin can do.
 */
export function topAdminId(): number | null {
  const marked = db.prepare("SELECT id FROM users WHERE top = 1 AND role = 'admin' ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  if (marked) return marked.id;
  const first = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  if (!first) return null;
  setTopAdmin(first.id);
  return first.id;
}

export function setTopAdmin(id: number): void {
  db.prepare('UPDATE users SET top = (id = ?)').run(id);
}
// Speed per member in bytes/s: NULL = site default, 0 = no limit.
addColumn('users', 'speed_down', 'INTEGER');
addColumn('users', 'speed_up', 'INTEGER');
addColumn('users', 'hidden_screens', 'TEXT');
// Which version of the terms/privacy policy the member agreed to, and when.
addColumn('users', 'terms_version', 'INTEGER');
addColumn('users', 'terms_agreed_at', 'INTEGER');
// E-mail (unique, case-insensitive) and when it was confirmed.
addColumn('users', 'email', 'TEXT');
addColumn('users', 'email_verified_at', 'INTEGER');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email COLLATE NOCASE) WHERE email IS NOT NULL');
// Linked Discord account (one Discord account per member), so the admin can reach them.
addColumn('users', 'discord_id', 'TEXT');
addColumn('users', 'discord_name', 'TEXT');
addColumn('users', 'discord_display', 'TEXT');
addColumn('users', 'discord_linked_at', 'INTEGER');
addColumn('users', 'totp_secret', 'TEXT');
addColumn('users', 'totp_on_at', 'INTEGER');
addColumn('users', 'totp_last_step', 'INTEGER');
addColumn('users', 'totp_recovery', 'TEXT');
// A mail when someone logs in on a browser this member never used before (0 = they don't want it), and those browsers.
addColumn('users', 'login_mail', 'INTEGER NOT NULL DEFAULT 1');
db.exec(`CREATE TABLE IF NOT EXISTS known_devices (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device  TEXT NOT NULL,
  at      INTEGER NOT NULL,
  PRIMARY KEY (user_id, device)
)`);
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_discord ON users(discord_id) WHERE discord_id IS NOT NULL');
// Per-folder permissions (older rows get the old behaviour: look + download).
addColumn('user_folders', 'perms', `TEXT NOT NULL DEFAULT '${JSON.stringify(['list', 'open', 'download', 'zip'])}'`);
addColumn('user_folders', 'own_only', 'INTEGER NOT NULL DEFAULT 0');
addColumn('user_folders', 'until', 'INTEGER');
// Who uploaded / created what (for "edit and delete only your own files").
db.exec(`CREATE TABLE IF NOT EXISTS file_owners (path TEXT PRIMARY KEY, user_id INTEGER NOT NULL, at INTEGER NOT NULL)`);
// Photos and videos by the day they were taken (photos.ts).
db.exec(`
  CREATE TABLE IF NOT EXISTS media_index (
    path  TEXT PRIMARY KEY,
    mtime REAL NOT NULL,
    size  INTEGER NOT NULL,
    kind  TEXT NOT NULL,
    taken INTEGER NOT NULL,
    seen  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS media_index_taken ON media_index(taken DESC, path DESC);
`);
addColumn('file_owners', 'size', 'INTEGER NOT NULL DEFAULT 0');
// 1 = the file itself was asked when it was taken (0: only its name or date so far, or an older version's row).
addColumn('media_index', 'read', 'INTEGER NOT NULL DEFAULT 0');
// Whose the things in the trash were, to give them back when restored. path = inside the item ('' = the item itself).
db.exec(`CREATE TABLE IF NOT EXISTS trash_owners (trash_id TEXT NOT NULL, path TEXT NOT NULL, user_id INTEGER NOT NULL, at INTEGER NOT NULL, size INTEGER NOT NULL, PRIMARY KEY (trash_id, path))`);
// 1 = noted in trash_owners when it was deleted (NULL: deleted by an older version, which didn't).
addColumn('trash', 'owners_kept', 'INTEGER');
// Share links that stop after so many downloads (NULL = no limit).
addColumn('shares', 'max_downloads', 'INTEGER');
addColumn('shares', 'mode', 'TEXT');
// 받기 링크: how much it may take in all (max_downloads: how many files), and how much came so far.
addColumn('shares', 'max_bytes', 'INTEGER');
addColumn('shares', 'got_bytes', 'INTEGER NOT NULL DEFAULT 0');
// The shared thing is in the trash (this item, at this place inside it): the link sleeps until it is put back.
addColumn('shares', 'trash_id', 'TEXT');
addColumn('shares', 'trash_rel', 'TEXT');
// Since when a file isn't on the disk any more (deleted on the NAS itself): it stops counting toward the quota.
addColumn('file_owners', 'missing_at', 'INTEGER');
addColumn('invite_uses', 'outcome', 'TEXT'); // 'rejected' | 'deleted' once the account is gone
// Audit log: where and from what device.
addColumn('activity', 'ip', 'TEXT');
addColumn('activity', 'country', 'TEXT');
addColumn('activity', 'ua', 'TEXT');
addColumn('activity', 'detail', 'TEXT');
db.exec('CREATE INDEX IF NOT EXISTS activity_user ON activity(user_id, at)');
// Logged-in devices.
addColumn('sessions', 'ip', 'TEXT');
addColumn('sessions', 'country', 'TEXT');
addColumn('sessions', 'ua', 'TEXT');
addColumn('sessions', 'last_seen_at', 'INTEGER');

export interface Share {
  id: string;
  path: string;
  is_dir: number;
  created_by: number | null;
  created_at: number;
  expires_at: number | null;
  password_hash: string | null;
  downloads: number;
  /** The link stops once it was downloaded this many times (null = no limit). */
  max_downloads: number | null;
  /** 'receive' = a 받기 링크: visitors may only send files into the folder (downloads counts files received). */
  mode: string | null;
  trash_id: string | null;
  max_bytes: number | null;
  got_bytes: number;
}

export interface TrashItem {
  id: string;
  original_path: string;
  name: string;
  is_dir: number;
  size: number;
  deleted_by: number | null;
  deleted_at: number;
  owners_kept: number | null;
}

/**
 * A new member id that was never used before. SQLite would hand a deleted member's id to the next
 * signup, and then that person would inherit the old member's activity log and file ownership.
 */
db.exec('CREATE TABLE IF NOT EXISTS id_seq (name TEXT PRIMARY KEY, value INTEGER NOT NULL)');
export function nextUserId(): number {
  const used = (sql: string) => (db.prepare(sql).get() as { n: number | null }).n ?? 0;
  const last = Math.max(
    (db.prepare("SELECT value FROM id_seq WHERE name = 'users'").get() as { value: number } | undefined)?.value ?? 0,
    used('SELECT MAX(id) AS n FROM users'),
    used('SELECT MAX(user_id) AS n FROM activity'),
    used('SELECT MAX(user_id) AS n FROM invite_uses'),
    used('SELECT MAX(user_id) AS n FROM file_owners'),
    used('SELECT MAX(user_id) AS n FROM trash_owners'),
  );
  const id = last + 1;
  db.prepare("INSERT INTO id_seq (name, value) VALUES ('users', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value").run(id);
  return id;
}
