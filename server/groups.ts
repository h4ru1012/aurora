// Groups ("가족", "친구") with folder permissions, and the effective permissions of a member:
// group grants for the same folder are combined; a member's own grant for that folder wins.
import { users } from './auth.ts';
import { CONTAINER_DIR, containerGrant } from './containers.ts';
import { hasScreen } from './screens.ts';
import { addColumn, db, grantLive, normalizePerms, type Grant, type Perm } from './db.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS groups (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS group_members (
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS group_folders (
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    path     TEXT NOT NULL,
    perms    TEXT NOT NULL,
    own_only INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (group_id, path)
  );
`);
addColumn('group_folders', 'until', 'INTEGER');
addColumn('groups', 'hidden_screens', 'TEXT');

export interface Group {
  id: number;
  name: string;
}

const parsePerms = (raw: string): Perm[] => {
  try {
    return normalizePerms(JSON.parse(raw));
  } catch {
    return [];
  }
};

// Effective grants are read on every file request, so they are cached until anything changes.
let version = 0;
const cache = new Map<number, { v: number; grants: Grant[]; nextEnd: number }>();
export function bumpGrants(): void {
  version++;
  if (cache.size > 1000) cache.clear();
}

export const groups = {
  all(): Group[] {
    return db.prepare('SELECT id, name FROM groups ORDER BY name').all() as unknown as Group[];
  },
  byId(id: number): Group | undefined {
    return db.prepare('SELECT id, name FROM groups WHERE id = ?').get(id) as Group | undefined;
  },
  of(userId: number): Group[] {
    return db
      .prepare('SELECT g.id, g.name FROM groups g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY g.name')
      .all(userId) as unknown as Group[];
  },
  members(groupId: number): number[] {
    return (db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(groupId) as { user_id: number }[]).map((r) => r.user_id);
  },
  folders(groupId: number): Grant[] {
    const rows = db.prepare('SELECT path, perms, own_only, until FROM group_folders WHERE group_id = ? ORDER BY path').all(groupId) as {
      path: string;
      perms: string;
      own_only: number;
      until: number | null;
    }[];
    return rows.map((r) => ({ path: r.path, perms: parsePerms(r.perms), ownOnly: r.own_only === 1, ...(r.until ? { until: r.until } : {}) }));
  },
  setFolders(groupId: number, grants: Grant[]): void {
    db.prepare('DELETE FROM group_folders WHERE group_id = ?').run(groupId);
    const ins = db.prepare('INSERT OR REPLACE INTO group_folders (group_id, path, perms, own_only, until) VALUES (?, ?, ?, ?, ?)');
    for (const g of grants) ins.run(groupId, g.path, JSON.stringify(g.perms), g.ownOnly ? 1 : 0, g.until ?? null);
    bumpGrants();
  },
  setMembers(groupId: number, userIds: number[]): void {
    db.prepare('DELETE FROM group_members WHERE group_id = ?').run(groupId);
    const ins = db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)');
    for (const u of userIds) ins.run(groupId, u);
    bumpGrants();
  },
  /** Which groups one member is in. */
  setUserGroups(userId: number, groupIds: number[]): void {
    db.prepare('DELETE FROM group_members WHERE user_id = ?').run(userId);
    const ins = db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)');
    for (const g of groupIds) if (groups.byId(g)) ins.run(g, userId);
    bumpGrants();
  },
};

/** Everything a member may do: group grants (combined), overridden by the member's own grants. */
export function effectiveGrants(userId: number): Grant[] {
  const now = Date.now();
  const hit = cache.get(userId);
  // A grant that ran out since: worked out again.
  if (hit && hit.v === version && now < hit.nextEnd) return hit.grants;
  let nextEnd = Infinity;
  // Grants past their end date count as if they were never given (a group's grant may then apply again).
  const live = (x: Grant) => {
    if (!grantLive(x, now)) return false;
    if (x.until) nextEnd = Math.min(nextEnd, x.until);
    return true;
  };
  const byPath = new Map<string, Grant>();
  const edits = (x: Grant) => x.perms.includes('rename') || x.perms.includes('move') || x.perms.includes('delete');
  for (const g of groups.of(userId)) {
    for (const gr of groups.folders(g.id).filter(live)) {
      const prev = byPath.get(gr.path);
      if (!prev) {
        byPath.set(gr.path, { ...gr, perms: [...gr.perms] });
        continue;
      }
      // Any group that allows something allows it; "own files only" stays only if every group that edits says so.
      const ownOnly = (edits(prev) || edits(gr)) && (edits(prev) ? prev.ownOnly : true) && (edits(gr) ? gr.ownOnly : true);
      // Together they last as long as the longest one.
      const until = prev.until && gr.until ? Math.max(prev.until, gr.until) : null;
      byPath.set(gr.path, { path: gr.path, perms: [...new Set([...prev.perms, ...gr.perms])], ownOnly, ...(until ? { until } : {}) });
    }
  }
  for (const own of users.folders(userId).filter(live)) byPath.set(own.path, own);
  // Nobody is given 컨테이너 or someone else's: those are private, whatever a grant says.
  for (const p of [...byPath.keys()]) if (p === CONTAINER_DIR || p.startsWith(CONTAINER_DIR + '/')) byPath.delete(p);
  // Their own 컨테이너: always everything, whatever else was set for that path (unless the admin gives them none).
  const u = users.byId(userId);
  const home = u && hasScreen(u, 'container') ? containerGrant(u) : null;
  if (home) byPath.set(home.path, home);
  const grants = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  cache.set(userId, { v: version, grants, nextEnd });
  return grants;
}
