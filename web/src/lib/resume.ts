// Where a video was left off, in this browser. Kept under a number made from the path, not the path itself.
const KEY = 'aurora:watched';
type Map = Record<string, [t: number, at: number]>;

const idOf = (path: string) => {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < path.length; i++) {
    a = Math.imul(a ^ path.charCodeAt(i), 16777619);
    b = (Math.imul(b, 33) + path.charCodeAt(i)) | 0;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
};
const read = (): Map => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Map;
  } catch {
    return {};
  }
};

export const leftOffAt = (path: string): number => read()[idOf(path)]?.[0] ?? 0;

/** Notes the place; the first seconds and the end count as not started and finished. */
export function noteWatched(path: string, t: number, duration: number): void {
  if (!Number.isFinite(duration) || duration < 60) return;
  const m = read();
  if (t < 15 || t > duration - Math.max(15, duration * 0.03)) delete m[idOf(path)];
  else m[idOf(path)] = [Math.floor(t), Date.now()];
  const keep = Object.entries(m).sort((a, b) => b[1][1] - a[1][1]).slice(0, 300);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    // private window
  }
}
