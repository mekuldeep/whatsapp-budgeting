// Runs the web API and the pages on Node.
import http from 'node:http';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { createApi, HEADERS } from './http.js';

const FILES = { '/': ['public/index.html', 'text/html'], '/dashboard': ['public/dashboard.html', 'text/html'], '/styles.css': ['public/styles.css', 'text/css'], '/engine.js': ['src/core/engine.js', 'text/javascript'], '/family.js': ['src/core/family.js', 'text/javascript'], '/report.js': ['src/core/report.js', 'text/javascript'] };
for (const f of ['app', 'backend', 'dashboard', 'link', 'ui']) FILES[`/${f}.js`] = [`public/${f}.js`, 'text/javascript'];

export function createHandler({ service, accessCode = '', production = false }) {
  const tries = new Map(); // wrong access codes by address
  const limiter = ip => {
    const t = tries.get(ip), live = t && t.until > Date.now();
    return { allowed: !(live && t.n >= 10), wrong() { if (tries.size > 5000) tries.clear(); tries.set(ip, { n: (live ? t.n : 0) + 1, until: Date.now() + 6e5 }); } };
  };
  const api = createApi({ service, accessCode, production, limiter });
  return async (req, res) => {
    try {
      const at = new URL(req.url, 'http://x'), path = at.pathname, f = req.method === 'GET' && Object.hasOwn(FILES, path) && FILES[path];
      if (f) {
        const data = await readFile(new URL('../' + f[0], import.meta.url));
        res.writeHead(200, { ...HEADERS, 'content-type': f[1] + '; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(data);
      }
      const has = !['GET', 'HEAD'].includes(req.method);
      const r = await api(new Request('http://x' + path + at.search, { method: req.method, headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string'), ...(has && { body: Readable.toWeb(req), duplex: 'half' }) }), req.socket.remoteAddress);
      res.writeHead(r.status, { ...Object.fromEntries(r.headers), ...(r.status >= 400 && { connection: 'close' }) }); res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500, HEADERS); res.end(); }
  };
}
export const listen = (handler, port) => new Promise(ok => { const s = http.createServer({ requestTimeout: 60000 }, handler); s.listen(port, () => ok(s)); });
