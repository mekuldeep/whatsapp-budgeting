import http from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fail } from './service.js';

const FILES = { '/': ['public/index.html', 'text/html'], '/dashboard': ['public/dashboard.html', 'text/html'], '/styles.css': ['public/styles.css', 'text/css'], '/chat.js': ['public/chat.js', 'text/javascript'], '/dashboard.js': ['public/dashboard.js', 'text/javascript'], '/engine.js': ['src/core/engine.js', 'text/javascript'] };
const HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(), geolocation=()',
};
const sha = s => createHash('sha256').update(s).digest();

export function createHandler({ service, accessCode = '', production = false }) {
  const tries = new Map(); // wrong access codes by address
  async function body(req) {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw fail(415, 'Send JSON.');
    const parts = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 4.2e6) throw fail(413, 'That file is too large.'); parts.push(c); }
    try { return JSON.parse(Buffer.concat(parts).toString() || '{}') || {}; } catch { throw fail(400, 'Bad request.'); }
  }
  const sessionOf = req => /(?:^|;\s*)hisaab=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  const cookie = (v, age) => `hisaab=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${production ? '; Secure' : ''}`;

  async function route(req, res, path) {
    const json = (o, status = 200, extra = {}) => { res.writeHead(status, { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store', ...extra }); res.end(JSON.stringify(o)); };
    const at = `${req.method} ${path}`;
    if (at === 'GET /api/health') return json({ ok: true });
    if (at === 'GET /api/me') {
      const w = await service.whoIs(sessionOf(req), 'session'), me = w && await service.me(w.userId);
      return json(me ? { signedIn: true, ...me } : { signedIn: false, needsCode: !!accessCode });
    }
    if (at === 'POST /api/session') {
      const b = await body(req), ip = req.socket.remoteAddress, t = tries.get(ip);
      if (accessCode) {
        if (t && t.until > Date.now() && t.n >= 10) throw fail(429, 'Too many tries. Please wait 10 minutes.');
        if (!timingSafeEqual(sha(String(b.code || '')), sha(accessCode))) {
          if (tries.size > 5000) tries.clear();
          tries.set(ip, { n: (t && t.until > Date.now() ? t.n : 0) + 1, until: Date.now() + 6e5 });
          throw fail(403, 'That access code is not right.');
        }
      }
      return json({ ok: true }, 200, { 'set-cookie': cookie(await service.startWeb(b.phone), 30 * 86400) });
    }
    if (path.startsWith('/api/dashboard')) {
      const w = await service.whoIs(/^Bearer ([\w-]+)$/.exec(req.headers.authorization || '')?.[1], 'dashboard');
      if (!w) throw fail(401, 'This link has expired. Type "dashboard" in the chat to get a new one.');
      if (at === 'GET /api/dashboard') return json(await service.dashboard(w));
      if (at === 'POST /api/dashboard') { const b = await body(req); return json(await service.edit(w, b.op, b.data || {})); }
    }
    if (['POST /api/message', 'DELETE /api/me', 'DELETE /api/session'].includes(at)) {
      const b = await body(req), w = await service.whoIs(sessionOf(req), 'session'); // asking for JSON also blocks forms on other sites
      if (!w) throw fail(401, 'Please start again.');
      if (at === 'POST /api/message') return json({ replies: await service.message(w.userId, b) });
      if (at === 'DELETE /api/me') await service.erase(w.userId); else await service.signOut(sessionOf(req));
      return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
    }
    const f = req.method === 'GET' && Object.hasOwn(FILES, path) && FILES[path];
    if (!f) throw fail(404, 'Not found.');
    const data = await readFile(new URL('../' + f[0], import.meta.url));
    res.writeHead(200, { ...HEADERS, 'content-type': f[1] + '; charset=utf-8', 'cache-control': 'no-cache' }); res.end(data);
  }
  return async (req, res) => {
    try { await route(req, res, new URL(req.url, 'http://x').pathname); }
    catch (e) {
      if (!e.expose) console.error(e);
      if (res.headersSent) return res.end();
      res.writeHead(e.expose ? e.status : 500, { ...HEADERS, 'content-type': 'application/json', connection: 'close' });
      res.end(JSON.stringify({ error: e.expose ? e.message : 'Something went wrong. Please try again.' }));
    }
  };
}
export const listen = (handler, port) => new Promise(ok => { const s = http.createServer({ requestTimeout: 60000 }, handler); s.listen(port, () => ok(s)); });
