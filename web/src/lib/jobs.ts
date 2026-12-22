// Copying and unzipping run on the server; when one takes a while the answer is a job, shown as a notice that counts up.
import { toast } from 'sonner';
import { api, ApiError } from './api';

interface JobView<T> {
  job: string;
  state: 'run' | 'done' | 'error';
  done: number;
  total: number;
  error?: string;
  result?: T;
}

/** Starts it and waits for the end. Throws what went wrong; null when it was stopped by hand. */
export async function runJob<T>(url: string, body: Record<string, unknown>, label: string): Promise<T | null> {
  let j = await api.post<JobView<T>>(url, body);
  let id: string | number | undefined;
  let stopped = false;
  let misses = 0;
  try {
    while (j.state === 'run') {
      const pct = j.total ? ` ${Math.min(99, Math.floor((j.done / j.total) * 100))}%` : '';
      id = toast.loading(`${label}${pct}`, { id, action: { label: '그만', onClick: () => ((stopped = true), void api.del(`/api/jobs/${j.job}`).catch(() => {})) } });
      await new Promise((r) => setTimeout(r, 1000));
      try {
        j = await api.get<JobView<T>>(`/api/jobs/${j.job}`);
        misses = 0;
      } catch (err) {
        // The server may be away for a moment; one that says "no such job" was restarted.
        if ((err instanceof ApiError && err.status >= 400 && err.status < 500) || ++misses > 20) throw err;
      }
    }
  } finally {
    if (id !== undefined) toast.dismiss(id);
  }
  if (j.state === 'error') {
    if (stopped) return null;
    throw new ApiError(500, j.error ?? '문제가 생겼어요.');
  }
  return j.result ?? null;
}
