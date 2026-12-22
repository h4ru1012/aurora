// Work that may take minutes (copying, unzipping): the request answers at once with a job, the page asks how far it is.
// Kept in memory only: after a restart the work is gone and so is what it had half done (see transfer.ts).
import { PathError } from './files.ts';
import { fsErrorMessage, randomId } from './util.ts';

export interface Job {
  id: string;
  userId: number;
  state: 'run' | 'done' | 'error';
  /** Bytes so far, and in all. */
  done: number;
  total: number;
  error?: string;
  result?: unknown;
  endedAt: number;
  stop: AbortController;
}

const jobs = new Map<string, Job>();
const PER_USER = 3;
/** A short piece of work is simply answered; only what takes longer than this becomes a job to ask about. */
const ANSWER_WITHIN = 1500;

const view = (j: Job) => ({ job: j.id, state: j.state, done: j.done, total: j.total, ...(j.error ? { error: j.error } : {}), ...(j.result ? { result: j.result } : {}) });

export async function runJob(userId: number, work: (j: Job) => Promise<unknown>) {
  for (const [k, j] of jobs) if (j.state !== 'run' && Date.now() - j.endedAt > 10 * 60_000) jobs.delete(k);
  if ([...jobs.values()].filter((j) => j.userId === userId && j.state === 'run').length >= PER_USER) throw new PathError(429, '하고 있는 일이 많아요. 끝나면 다시 해 주세요.');
  const j: Job = { id: randomId(16), userId, state: 'run', done: 0, total: 0, endedAt: 0, stop: new AbortController() };
  jobs.set(j.id, j);
  const p = work(j)
    .then((r) => {
      j.result = r;
      j.state = 'done';
    })
    .catch((err: unknown) => {
      j.state = 'error';
      j.error = j.stop.signal.aborted ? '그만뒀어요.' : err instanceof PathError ? err.message : fsErrorMessage(err).message;
      if (!j.stop.signal.aborted && !(err instanceof PathError)) console.warn(`[Aurora] 작업 실패: ${String(err)}`);
    })
    .finally(() => (j.endedAt = Date.now()));
  await Promise.race([p, new Promise((r) => setTimeout(r, ANSWER_WITHIN))]);
  return view(j);
}

const mine = (id: string, userId: number) => {
  const j = jobs.get(id);
  return j?.userId === userId ? j : null;
};
export const jobView = (id: string, userId: number) => {
  const j = mine(id, userId);
  return j && view(j);
};
export function stopJob(id: string, userId: number): boolean {
  const j = mine(id, userId);
  j?.stop.abort();
  return !!j;
}
