// 화면 권한: which pages (최근 파일, 갤러리, ...) a member gets. Chosen by an admin on 관리 → 화면 권한.
// What is kept is the list of *hidden* ones, so a page added in a later version shows until someone hides it.
// The member's own choice wins, then their groups' (together: shown if any of them shows it), then everyone's.
// Admins always see everything; 저장 공간 and 관리 are never a member's.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { currentUser, requireUser } from './auth.ts';
import { db, type User } from './db.ts';
import { getSettings } from './settings.ts';

export const SCREENS = {
  recent: '최근 파일',
  photos: '갤러리',
  search: '검색',
  container: '컨테이너',
  shares: '공유 링크',
  trash: '휴지통',
} as const;
export type Screen = keyof typeof SCREENS;
const KEYS = Object.keys(SCREENS) as Screen[];

/** A list of hidden pages as it was sent; undefined = not one. */
export function cleanScreens(v: unknown): Screen[] | undefined {
  if (!Array.isArray(v) || v.some((x) => !KEYS.includes(x as Screen))) return undefined;
  return KEYS.filter((k) => v.includes(k));
}

export const screensText = (hidden: readonly string[] | null) =>
  hidden === null ? '기본값' : hidden.length ? `숨김: ${hidden.map((k) => SCREENS[k as Screen] ?? k).join(', ')}` : '모두 보임';

/** As kept in the database; null = nothing chosen here. */
export function parseScreens(raw: string | null | undefined): Screen[] | null {
  if (!raw) return null;
  try {
    return KEYS.filter((k) => (JSON.parse(raw) as string[]).includes(k));
  } catch {
    return null;
  }
}

/** The pages this person doesn't get. */
export function hiddenScreens(u: Pick<User, 'id' | 'role' | 'hidden_screens'>): Screen[] {
  if (u.role === 'admin') return [];
  const own = parseScreens(u.hidden_screens);
  if (own) return own;
  const byGroup = (
    db.prepare('SELECT g.hidden_screens AS h FROM groups g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = ? AND g.hidden_screens IS NOT NULL').all(u.id) as { h: string }[]
  ).map((r) => parseScreens(r.h) ?? []);
  if (byGroup.length) return KEYS.filter((k) => byGroup.every((h) => h.includes(k)));
  return cleanScreens(getSettings().hiddenScreens) ?? [];
}

export const hasScreen = (u: Pick<User, 'id' | 'role' | 'hidden_screens'>, s: Screen) => !hiddenScreens(u).includes(s);

/** For a page's own data: logged in, and the page is theirs to see. */
export const requireScreen = (s: Screen) => async (req: FastifyRequest, reply: FastifyReply) => {
  const refused = await requireUser(req, reply);
  if (refused) return refused;
  if (!hasScreen(currentUser(req)!, s)) return reply.code(403).send({ error: '관리자가 이 화면을 열어 두지 않았어요.' });
  return undefined;
};
