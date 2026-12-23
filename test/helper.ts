// Starts a real server on a temp data folder, for the test files that want one of their own.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '..');

export class Client {
  cookie = '';
  base: string;
  /** Pretend address (TRUST_PROXY is this machine). */
  ip: string | null;
  constructor(base: string, ip: string | null = null) {
    this.base = base;
    this.ip = ip;
  }
  headers(extra: Record<string, string> = {}): Record<string, string> {
    return { origin: this.base, ...(this.cookie ? { cookie: this.cookie } : {}), ...(this.ip ? { 'x-forwarded-for': this.ip } : {}), ...extra };
  }
  get(url: string, extra: Record<string, string> = {}): Promise<Response> {
    return fetch(this.base + url, { headers: this.headers(extra) });
  }
  async req(method: string, url: string, body?: unknown, raw?: Buffer) {
    const headers = this.headers(body !== undefined ? { 'content-type': 'application/json' } : raw ? { 'content-type': 'application/octet-stream' } : {});
    const res = await fetch(this.base + url, { method, headers, body: raw ? new Uint8Array(raw) : body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) {
      const kv = c.split(';')[0];
      const k = kv.split('=')[0];
      this.cookie = [...this.cookie.split('; ').filter((x) => x && !x.startsWith(`${k}=`)), kv].join('; ');
    }
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json, headers: res.headers };
  }
  /** Uploads one small file in one piece. */
  async put(dir: string, name: string, data: Buffer | string, extra: object = {}) {
    const buf = Buffer.from(data);
    const up = await this.req('POST', '/api/uploads', { dir, name, size: buf.length, ...extra });
    if (up.status !== 201 || !buf.length) return up;
    return this.req('PUT', `/api/uploads/${up.json.id}?offset=0`, undefined, buf);
  }
}

export interface TestServer {
  base: string;
  files: string;
  tmp: string;
  admin: Client;
  /** A member let in with these folders, logged in, from an address of their own. */
  member: (username: string, folders: unknown[], extra?: object) => Promise<{ c: Client; id: number }>;
  /** Stops the server, lets `between` change its files, and starts it again on the same data. */
  restart: (between?: () => void) => Promise<void>;
  stop: () => Promise<void>;
}

let addresses = 0;
export async function startServer(name: string, firstPort: number, env: Record<string, string> = {}): Promise<TestServer> {
  const tmp = path.join(root, 'data', `${name}-${process.pid}`);
  const files = path.join(tmp, 'files');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(files, { recursive: true });
  const port = firstPort + (process.pid % 90);
  const base = `http://localhost:${port}`;
  let server: ChildProcess;
  const run = async () => {
    server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/main.ts'], {
      cwd: root,
      env: { ...process.env, PORT: String(port), DATA_DIR: path.join(tmp, 'db'), FILES_ROOT: files, TRUST_PROXY: '127.0.0.1', LOG_LEVEL: 'warn', SKY_SERVICES_URL: 'http://127.0.0.1:9', UPDATE_REGISTRY_URL: 'http://127.0.0.1:9', ...env },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    for (let i = 0; i < 75; i++) {
      try {
        if ((await fetch(`${base}/healthz`)).ok) break;
      } catch {
        // not yet
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  };
  const halt = async () => {
    if (server.exitCode !== null) return;
    const exited = new Promise((r) => server.once('exit', r));
    server.kill();
    await exited;
  };
  await run();
  const admin = new Client(base);
  assert.equal((await admin.req('POST', '/api/setup', { siteName: 't', username: 'boss', name: '대장', password: 'boss-password', folders: [], signupOpen: true, cdnEnabled: true })).status, 200);
  return {
    base,
    files,
    tmp,
    admin,
    member: async (username, folders, extra = {}) => {
      const c = new Client(base, `192.0.2.${++addresses}`);
      const s = await c.req('POST', '/api/auth/signup', { agree: true, username, name: username, password: 'member-pass', ...extra });
      assert.equal(s.status, 201, JSON.stringify(s.json));
      const id = (await admin.req('GET', '/api/admin/users')).json.users.find((u: { username: string }) => u.username === username).id as number;
      const ok = await admin.req('PATCH', `/api/admin/users/${id}`, { status: 'active', folders });
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
      assert.equal((await c.req('POST', '/api/auth/login', { username, password: 'member-pass' })).status, 200);
      return { c, id };
    },
    restart: async (between) => {
      await halt();
      between?.();
      await run();
    },
    stop: async () => {
      await halt();
      // Windows may hold the database a moment longer.
      for (let i = 0; i < 10; i++) {
        try {
          fs.rmSync(tmp, { recursive: true, force: true });
          return;
        } catch {
          await new Promise((r) => setTimeout(r, 300));
        }
      }
    },
  };
}

export const ALL = ['list', 'open', 'download', 'zip', 'upload', 'mkdir', 'rename', 'move', 'delete', 'share'];
export const enc = encodeURIComponent;
