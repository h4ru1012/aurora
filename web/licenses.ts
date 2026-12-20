import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/** Built into the page without being a module of it: the CSS reset, and the font's files. */
const ALWAYS = ['tailwindcss', '@fontsource-variable/noto-sans-kr'];

/**
 * Writes licenses.txt next to the built page: Aurora's own license, then the license of every package that is
 * part of the page or of the server. Their authors ask that the text goes along with every copy.
 */
export function licenses(repo: string): Plugin {
  return {
    name: 'aurora-licenses',
    apply: 'build',
    generateBundle(_options, bundle) {
      const dirs = new Set(ALWAYS.map((n) => `node_modules/${n}`));
      // What really went into the page.
      for (const out of Object.values(bundle)) {
        if (out.type !== 'chunk') continue;
        for (const id of out.moduleIds) {
          const m = /^.*(node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(path.relative(repo, id.replace(/^\0/, '')).replaceAll('\\', '/'));
          if (m) dirs.add(m[0].slice(0, -1));
        }
      }
      // What the server runs on.
      const lock = JSON.parse(fs.readFileSync(path.join(repo, 'package-lock.json'), 'utf8')) as { packages: Record<string, { dev?: boolean }> };
      for (const [dir, info] of Object.entries(lock.packages)) if (dir && !info.dev && fs.existsSync(path.join(repo, dir))) dirs.add(dir);

      const parts = new Map<string, string>();
      for (const dir of dirs) {
        const full = path.join(repo, dir);
        const pkg = JSON.parse(fs.readFileSync(path.join(full, 'package.json'), 'utf8')) as { name: string; version: string; license?: string; homepage?: string };
        const texts = fs
          .readdirSync(full)
          .filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && fs.statSync(path.join(full, f)).isFile())
          .map((f) => fs.readFileSync(path.join(full, f), 'utf8').replaceAll('\r\n', '\n').trim());
        const title = `${pkg.name} ${pkg.version} (${pkg.license ?? 'see below'})`;
        parts.set(title, [title, pkg.homepage, '', texts.join('\n\n') || `License: ${pkg.license}`].filter((l) => l !== undefined).join('\n'));
      }
      const line = `\n\n${'='.repeat(78)}\n\n`;
      const own = fs.readFileSync(path.join(repo, 'LICENSE'), 'utf8').trim();
      const intro =
        'Aurora 의 라이선스와, Aurora 안에 들어 있는 다른 사람들의 소프트웨어·글꼴 라이선스예요.\n' +
        '아래 패키지와 글꼴에는 Aurora 의 라이선스가 아니라 각자의 라이선스가 적용돼요.\n' +
        'Docker 이미지에는 FFmpeg 와 Debian 패키지도 들어 있어요. 그 라이선스는 이미지 안 /usr/share/doc/*/copyright 에,\n' +
        'GPL·LGPL 원문은 /usr/share/common-licenses 에 있어요.';
      const sorted = [...parts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, text]) => text);
      this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: [intro, own, ...sorted].join(line) + '\n' });
    },
  };
}
