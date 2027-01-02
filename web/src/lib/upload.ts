// Upload manager: resumable, parallel chunk uploads shared across the whole app.
import { useSyncExternalStore } from 'react';
import { ApiError, api } from './api';
import { isJunk } from './kind';
import { refreshFiles } from './query';

export type UploadStatus = 'queued' | 'uploading' | 'done' | 'error' | 'canceled';

export interface UploadItem {
  key: string;
  file: File;
  dir: string;
  sub: string[];
  /** Takes the place of the file of this name (else it gets a free name). */
  replace?: boolean;
  name: string;
  size: number;
  sent: number;
  status: UploadStatus;
  error?: string;
  /** Server-side upload id once started. */
  uploadId?: string;
  startedAt?: number;
  /** Files added while others were still going belong together: the panel's bar is about all of them. */
  batch: number;
}

interface ChunkTask {
  item: UploadItem;
  index: number;
}

interface Running {
  chunkSize: number;
  pending: number[];
  inflight: Map<number, { loaded: number; xhr: XMLHttpRequest }>;
  doneBytes: number;
}

const RESUME_KEY = 'aurora:uploads';
// (Replacing or keeping both is part of it: an upload begun the one way doesn't go on the other way.)
const fingerprint = (f: File, dir: string, sub: string[], replace?: boolean) => `${dir}|${sub.join('/')}|${f.name}|${f.size}|${f.lastModified}${replace ? '|replace' : ''}`;

function readResume(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(RESUME_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}
function writeResume(map: Record<string, string>) {
  try {
    localStorage.setItem(RESUME_KEY, JSON.stringify(map));
  } catch {
    // storage full / private mode
  }
}

class UploadManager {
  items: UploadItem[] = [];
  private listeners = new Set<() => void>();
  private running = new Map<string, Running>();
  private starting = new Map<string, Promise<void>>();
  private workers = 0;
  private parallel = 3;
  private configLoaded: Promise<void> | null = null;
  private snapshot: UploadItem[] = [];
  private seq = 0;
  private batch = 0;
  private unloading = false;

  constructor() {
    window.addEventListener('pagehide', () => (this.unloading = true));
    window.addEventListener('beforeunload', (e) => {
      if (this.items.some((i) => i.status === 'uploading' || i.status === 'queued')) {
        e.preventDefault();
      }
    });
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.snapshot;

  private soon: ReturnType<typeof setTimeout> | null = null;
  private emit() {
    if (this.soon) clearTimeout(this.soon);
    this.soon = null;
    // One that hasn't changed stays the same object, so its line isn't drawn again (there can be thousands).
    const before = new Map(this.snapshot.map((i) => [i.key, i]));
    this.snapshot = this.items.map((i) => {
      const b = before.get(i.key);
      return b && b.sent === i.sent && b.status === i.status && b.error === i.error && b.batch === i.batch && b.uploadId === i.uploadId ? b : { ...i };
    });
    for (const l of this.listeners) l();
  }
  /** While files are on their way: a few times a second is enough. */
  private emitSoon() {
    this.soon ??= setTimeout(() => this.emit(), 200);
  }
  private refreshing = false;
  private refreshSoon() {
    if (this.refreshing) return;
    this.refreshing = true;
    setTimeout(() => {
      this.refreshing = false;
      refreshFiles();
    }, 300);
  }

  private loadConfig() {
    this.configLoaded ??= api
      .get<{ parallel: number }>('/api/uploads/config')
      .then((c) => {
        this.parallel = c.parallel;
      })
      .catch(() => {});
    return this.configLoaded;
  }

  add(files: { file: File; sub?: string[]; replace?: boolean }[], dir: string) {
    if (!this.items.some((i) => i.status === 'queued' || i.status === 'uploading')) this.batch++;
    for (const { file, sub = [], replace } of files) {
      this.items.push({ key: `u${++this.seq}`, file, dir, sub, replace, name: file.name, size: file.size, sent: 0, status: 'queued', batch: this.batch });
    }
    this.emit();
    void this.loadConfig().then(() => this.pump());
  }

  cancel(key: string) {
    const item = this.items.find((i) => i.key === key);
    if (!item || item.status === 'done') return;
    const r = this.running.get(key);
    if (r) for (const { xhr } of r.inflight.values()) xhr.abort();
    this.running.delete(key);
    if (item.uploadId) void api.del(`/api/uploads/${item.uploadId}`).catch(() => {});
    this.forgetResume(item);
    item.status = 'canceled';
    this.emit();
  }

  retry(key: string) {
    const item = this.items.find((i) => i.key === key);
    if (!item || (item.status !== 'error' && item.status !== 'canceled')) return;
    if (!this.items.some((i) => i.status === 'queued' || i.status === 'uploading')) this.batch++;
    item.batch = this.batch;
    item.status = 'queued';
    item.error = undefined;
    item.uploadId = undefined; // start() resumes from the saved id if the server still has it
    this.emit();
    this.pump();
  }

  clearAll() {
    for (const i of this.items) if (i.status === 'queued' || i.status === 'uploading') this.cancel(i.key);
    this.items = [];
    this.emit();
  }

  private forgetResume(item: UploadItem) {
    const map = readResume();
    delete map[fingerprint(item.file, item.dir, item.sub, item.replace)];
    writeResume(map);
  }

  private fail(item: UploadItem, message: string) {
    const r = this.running.get(item.key);
    if (r) for (const { xhr } of r.inflight.values()) xhr.abort();
    this.running.delete(item.key);
    item.status = 'error';
    item.error = message;
    this.emit();
  }

  private finish(item: UploadItem) {
    this.running.delete(item.key);
    this.forgetResume(item);
    item.status = 'done';
    item.sent = item.size;
    this.emitSoon();
    this.refreshSoon();
  }

  /** Still wanted? (Asked again after waiting: it may have been canceled meanwhile.) */
  private going = (item: UploadItem) => item.status === 'uploading';

  /** Creates (or resumes) the server-side upload. */
  private start(item: UploadItem): Promise<void> {
    const existing = this.starting.get(item.key);
    if (existing) return existing;
    const p = (async () => {
      item.status = 'uploading';
      item.startedAt = Date.now();
      this.emitSoon();
      const fp = fingerprint(item.file, item.dir, item.sub, item.replace);
      const resumeId = readResume()[fp];
      let info: { id: string; chunkSize: number; done: number[]; complete?: boolean } | null = null;
      if (resumeId) {
        info = await api.get<{ id: string; chunkSize: number; done: number[]; complete: boolean }>(`/api/uploads/${resumeId}`).catch(() => null);
      }
      if (!info) {
        info = await api.post<{ id: string; chunkSize: number; done: number[]; complete?: boolean }>('/api/uploads', {
          dir: item.dir,
          name: item.name,
          size: item.size,
          sub: item.sub,
          replace: item.replace,
          mtime: item.file.lastModified,
        });
        const map = readResume();
        map[fp] = info.id;
        writeResume(map);
      }
      // Canceled while the server was being asked: what it just set aside goes too.
      if (!this.going(item)) {
        if (!info.complete) void api.del(`/api/uploads/${info.id}`).catch(() => {});
        this.forgetResume(item);
        return;
      }
      item.uploadId = info.id;
      if (info.complete) {
        this.finish(item);
        return;
      }
      const count = Math.max(1, Math.ceil(item.size / info.chunkSize));
      const done = new Set(info.done);
      const pending: number[] = [];
      let doneBytes = 0;
      for (let i = 0; i < count; i++) {
        if (done.has(i)) doneBytes += Math.min(info.chunkSize, item.size - i * info.chunkSize);
        else pending.push(i);
      }
      this.running.set(item.key, { chunkSize: info.chunkSize, pending, inflight: new Map(), doneBytes });
      item.sent = doneBytes;
      this.emitSoon();
    })()
      .catch((err: unknown) => {
        if (this.going(item)) this.fail(item, err instanceof ApiError ? err.message : '업로드를 시작하지 못했어요.');
      })
      .finally(() => this.starting.delete(item.key));
    this.starting.set(item.key, p);
    return p;
  }

  private async nextTask(): Promise<ChunkTask | null> {
    for (;;) {
      // A chunk of a file that is already running…
      for (const item of this.items) {
        if (item.status !== 'uploading') continue;
        const r = this.running.get(item.key);
        if (r && r.pending.length) return { item, index: r.pending.shift()! };
      }
      // …or start the next queued file.
      const next = this.items.find((i) => i.status === 'queued');
      if (!next) {
        const startingNow = [...this.starting.values()];
        if (!startingNow.length) return null;
        await Promise.race(startingNow);
        continue;
      }
      await this.start(next);
    }
  }

  private pump() {
    while (this.workers < this.parallel) {
      this.workers++;
      void this.worker().finally(() => this.workers--);
    }
  }

  private async worker() {
    for (;;) {
      const task = await this.nextTask();
      if (!task) return;
      await this.sendChunk(task);
    }
  }

  private sendChunk({ item, index }: ChunkTask, attempt = 0): Promise<void> {
    const r = this.running.get(item.key);
    if (!r || item.status !== 'uploading') return Promise.resolve();
    const start = index * r.chunkSize;
    const end = Math.min(item.size, start + r.chunkSize);
    return new Promise<void>((resolve) => {
      const xhr = new XMLHttpRequest();
      r.inflight.set(index, { loaded: 0, xhr });
      const progress = () => {
        let inflight = 0;
        for (const v of r.inflight.values()) inflight += v.loaded;
        item.sent = Math.min(item.size, r.doneBytes + inflight);
        this.emitSoon();
      };
      xhr.upload.onprogress = (e) => {
        const f = r.inflight.get(index);
        if (f) f.loaded = e.loaded;
        progress();
      };
      const retryLater = (message: string) => {
        r.inflight.delete(index);
        if (this.unloading || !this.running.has(item.key)) return resolve(); // keep the resume info
        if (attempt >= 5) {
          this.fail(item, message);
          return resolve();
        }
        setTimeout(() => void this.sendChunk({ item, index }, attempt + 1).then(resolve), 1000 * 2 ** attempt);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          r.inflight.delete(index);
          r.doneBytes += end - start;
          progress();
          let body: { complete?: boolean } = {};
          try {
            body = JSON.parse(xhr.responseText) as { complete?: boolean };
          } catch {
            // ignore
          }
          if (body.complete) this.finish(item);
          resolve();
        } else if (xhr.status === 404 || xhr.status === 403 || xhr.status === 401 || xhr.status === 413 || xhr.status === 507) {
          r.inflight.delete(index);
          let message = '업로드가 멈췄어요.';
          try {
            message = (JSON.parse(xhr.responseText) as { error?: string }).error ?? message;
          } catch {
            // ignore
          }
          // Logged out or not allowed right now: what arrived stays, and '다시 시도' goes on from there.
          if (xhr.status !== 401 && xhr.status !== 403) this.forgetResume(item);
          this.fail(item, message);
          resolve();
        } else {
          retryLater(`업로드가 멈췄어요 (${xhr.status}).`);
        }
      };
      xhr.onerror = () => retryLater('연결이 끊겼어요.');
      xhr.onabort = () => {
        r.inflight.delete(index);
        resolve();
      };
      xhr.open('PUT', `/api/uploads/${item.uploadId}?offset=${start}`);
      xhr.setRequestHeader('content-type', 'application/octet-stream');
      xhr.send(item.file.slice(start, end));
    });
  }
}

export const uploads = new UploadManager();

export function useUploads(): UploadItem[] {
  return useSyncExternalStore(uploads.subscribe, uploads.getSnapshot);
}

/** Walks dropped folders (DataTransferItemList) into files with their sub-folder path. `skipped`: how many couldn't be read. */
export async function filesFromDrop(dt: DataTransfer): Promise<{ files: { file: File; sub: string[] }[]; skipped: number }> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return { files: [...dt.files].map((file) => ({ file, sub: [] })), skipped: 0 };
  const out: { file: File; sub: string[] }[] = [];
  let skipped = 0;
  const walk = async (entry: FileSystemEntry, sub: string[]): Promise<void> => {
    if (entry.isFile) {
      if (isJunk(entry.name)) return;
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)).catch(() => null);
      if (file) out.push({ file, sub });
      else skipped++;
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej)).catch(() => (skipped++, []));
        if (!batch.length) break;
        for (const child of batch) await walk(child, [...sub, entry.name]);
      }
    }
  };
  for (const e of entries) await walk(e, []);
  return { files: out, skipped };
}

/** <input webkitdirectory> gives webkitRelativePath "folder/sub/file.jpg". */
export function filesFromInput(list: FileList): { file: File; sub: string[] }[] {
  return [...list].filter((file) => !isJunk(file.name)).map((file) => {
    const parts = (file.webkitRelativePath || file.name).split('/');
    return { file, sub: parts.slice(0, -1) };
  });
}
