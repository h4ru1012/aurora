// Permissions, share links, favorites and the like name folders by path. Renamed or moved inside the app, the
// app updates them at once (rewriteRefs). Renamed or moved on the NAS itself (File Station, a shell, SMB), the
// app isn't told: so it remembers each such folder's identity on the disk (device + inode, which a rename or a
// move on the same volume keeps), and when a remembered path is gone it looks for the same folder elsewhere
// and moves every reference there.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { addColumn, db } from './db.ts';
import { isHiddenName } from './files.ts';
import { bumpGrants } from './groups.ts';
import { getSettings } from './settings.ts';
import { rewriteRefs } from './routes/fs.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS folder_ids (
    path TEXT PRIMARY KEY,
    dev  TEXT NOT NULL,
    ino  TEXT NOT NULL
  );
`);
// When the folder was made: a disk gives a deleted folder's inode to the next new one, which isn't the same folder.
addColumn('folder_ids', 'birth', 'TEXT');

/** Every path something points at: member and group permissions, links, favorites, invites, folder size caps. */
function referencedPaths(): string[] {
  const out = new Set<string>();
  for (const table of ['user_folders', 'group_folders', 'shares', 'favorites']) {
    for (const r of db.prepare(`SELECT DISTINCT path FROM ${table}${table === 'shares' ? ' WHERE trash_id IS NULL' : ''}`).all() as { path: string }[]) if (r.path) out.add(r.path);
  }
  for (const r of db.prepare('SELECT folders FROM invites').all() as { folders: string }[]) {
    try {
      for (const p of JSON.parse(r.folders) as unknown[]) if (typeof p === 'string' && p) out.add(p);
    } catch {
      /* broken row */
    }
  }
  for (const p of Object.keys(getSettings().folderQuotas)) out.add(p);
  return [...out];
}

interface Id {
  dev: string;
  ino: string;
  /** Made at (ns), or null when the disk or kernel can't tell (older ones answer with the last change instead). */
  birth: string | null;
}
const toId = (st: fs.BigIntStats): Id => ({
  dev: String(st.dev),
  ino: String(st.ino),
  birth: st.birthtimeNs > 0n && st.birthtimeNs !== st.ctimeNs ? String(st.birthtimeNs) : null,
});
const idOf = (abs: string): Id | null => {
  try {
    return toId(fs.statSync(abs, { bigint: true }));
  } catch {
    return null;
  }
};

/** How many folders and files one search may look at (a big NAS is searched in part rather than for minutes). */
const SEARCH_BUDGET = 300_000;

/**
 * Paths that weren't found: looked for again after half an hour, then an hour, two… up to a day. (A deleted
 * folder that a link still names is never found, and each look reads through all the files.)
 */
const RETRY_FIRST = 30 * 60_000;
const RETRY_MAX = 24 * 60 * 60_000;
const notFound = new Map<string, { next: number; wait: number }>();

let running: Promise<[string, string][]> | null = null;

/**
 * Moves references of folders that were renamed or moved outside the app, then remembers where everything is
 * now. Returns what moved ([from, to] pairs). Safe to run often: it only searches when something went missing,
 * and asked again while still looking, the same look answers both.
 */
export function followMovedFolders(): Promise<[string, string][]> {
  running ??= follow().finally(() => (running = null));
  return running;
}

async function follow(): Promise<[string, string][]> {
  const root = config.filesRoot;
  const known = db.prepare('SELECT path, dev, ino, birth FROM folder_ids').all() as unknown as ({ path: string } & Id)[];
  const missing = known.filter((k) => !fs.existsSync(path.join(root, k.path)));
  const moved: [string, string][] = [];
  const now = Date.now();
  for (const p of notFound.keys()) if (!missing.some((m) => m.path === p)) notFound.delete(p);
  if (missing.some((m) => (notFound.get(m.path)?.next ?? 0) <= now)) {
    const wanted = new Map(missing.map((m) => [`${m.dev}:${m.ino}`, m]));
    // One walk of the files for the lost identities (top-down, so a moved parent is found before its children).
    let budget = SEARCH_BUDGET;
    const found = new Map<string, string>();
    const queue: string[] = [''];
    while (queue.length && budget > 0 && found.size < wanted.size) {
      const rel = queue.shift()!;
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(path.join(root, rel), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (budget-- <= 0) break;
        if (isHiddenName(e.name) || e.name.startsWith('@') || e.name.startsWith('#')) continue;
        const childRel = rel ? `${rel}/${e.name}` : e.name;
        const id = await fs.promises.stat(path.join(root, childRel), { bigint: true }).then(toId, () => null);
        const key = id && `${id.dev}:${id.ino}`;
        const want = key && wanted.get(key);
        // Same inode but made at another time: a new folder that got the number of a deleted one.
        if (key && want && !found.has(key) && !(want.birth && id.birth && want.birth !== id.birth)) found.set(key, childRel);
        if (e.isDirectory()) queue.push(childRel);
      }
    }
    // Parents first: moving "사진" also carries "사진/여행", so its own entry then points at the right place.
    const pairs = [...found].map(([key, to]) => [wanted.get(key)!.path, to] as [string, string]).sort((a, b) => a[0].length - b[0].length);
    for (const [from, to] of pairs) {
      if (from === to || fs.existsSync(path.join(root, from))) continue;
      // A path that something still names under the old place (after its parent was carried over) is done already.
      const stillNamed = db.prepare('SELECT 1 FROM folder_ids WHERE path = ?').get(from);
      if (!stillNamed) continue;
      rewriteRefs(from, to); // permissions, links, favorites, icons, owners, trash, invites, size caps, these ids
      moved.push([from, to]);
    }
    if (moved.length) bumpGrants();
    for (const m of missing) {
      const wait = Math.min((notFound.get(m.path)?.wait ?? RETRY_FIRST / 2) * 2, RETRY_MAX);
      notFound.set(m.path, { next: now + wait, wait });
    }
  }
  rememberFolders();
  return moved;
}

/** Notes the disk identity of every path something points at (and forgets paths nothing names any more). */
export function rememberFolders(): void {
  const paths = referencedPaths();
  const upsert = db.prepare('INSERT INTO folder_ids (path, dev, ino, birth) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET dev = excluded.dev, ino = excluded.ino, birth = excluded.birth');
  for (const p of paths) {
    const id = idOf(path.join(config.filesRoot, p));
    if (id) upsert.run(p, id.dev, id.ino, id.birth);
  }
  const keep = new Set(paths);
  for (const r of db.prepare('SELECT path FROM folder_ids').all() as { path: string }[]) {
    // A path still named but missing right now stays remembered (it may turn up somewhere on the next look).
    if (!keep.has(r.path)) db.prepare('DELETE FROM folder_ids WHERE path = ?').run(r.path);
  }
}
