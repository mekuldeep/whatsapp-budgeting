// Collects the pages for Cloudflare in dist/, with the same security headers the Node server sends.
import { cp, rm, writeFile } from 'node:fs/promises';
import { HEADERS } from '../src/http.js';
await rm('dist', { recursive: true, force: true });
await cp('public', 'dist', { recursive: true });
await cp('src/core/engine.js', 'dist/engine.js'); await cp('src/core/family.js', 'dist/family.js'); await cp('src/core/report.js', 'dist/report.js'); await cp('src/core/members.js', 'dist/members.js');
await writeFile('dist/_headers', '/*\n' + Object.entries(HEADERS).map(([k, v]) => `  ${k}: ${v}\n`).join(''));
