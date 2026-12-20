import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import { defineConfig } from 'vite';
import { licenses } from './licenses.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
// The version this page was built from: a page left open across a server update reloads itself (lib/live.ts).
const version = (JSON.parse(fs.readFileSync(path.join(root, '..', 'package.json'), 'utf8')) as { version: string }).version;
const api = `http://localhost:${process.env.PORT || 3000}`;

export default defineConfig({
  root,
  plugins: [react(), tailwindcss(), licenses(path.join(root, '..'))],
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: { alias: { '@': path.join(root, 'src') } },
  server: {
    port: 5173,
    proxy: { '/api': api, '/c/': api },
  },
  build: {
    outDir: path.join(root, 'dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
  },
});
