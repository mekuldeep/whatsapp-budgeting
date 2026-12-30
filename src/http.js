// The web API, written with the standard Request and Response so that Node (src/server.js) and Cloudflare (src/cloudflare/worker.js) share it.
import { timingSafeEqual, createHash } from 'node:crypto';
import { fail } from './service.js';

export const HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(self), microphone=(self), geolocation=()',
};
const sha = s => createHash('sha256').update(s).digest();
export const sessionOf = req => /(?:^|;\s*)hisaab=([\w-]+)/.exec(req.headers.get('cookie') || '')?.[1];
export const bearerOf = req => /^Bearer ([\w-]+)$/.exec(req.headers.get('authorization') || '')?.[1];
export const failed = e => {
  if (!e.expose) console.error(e);
  return new Response(JSON.stringify({ error: e.expose ? e.message : 'Something went wrong. Please try again.' }), { status: e.expose ? e.status : 500, headers: { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' } });
};
async function body(req) {
  if (!/^application\/json/.test(req.headers.get('content-type') || '')) throw fail(415, 'Send JSON.');
  const parts = []; let size = 0;
  if (req.body) for await (const c of req.body) { size += c.length; if (size > 4.2e6) throw fail(413, 'That file is too large.'); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts).toString() || '{}') || {}; } catch { throw fail(400, 'Bad request.'); }
}

// limiter(ip) -> { allowed, wrong() } slows down guessing of the access code.
export function createApi({ service, accessCode = '', production = false, limiter }) {
  const cookie = (v, age) => `hisaab=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${production ? '; Secure' : ''}`;
  const json = (o, extra = {}) => new Response(JSON.stringify(o), { headers: { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
  async function pdf(w, req) {
    const r = await service.report(w.userId, Object.fromEntries(new URL(req.url).searchParams)), { 'content-security-policy': _, ...safe } = HEADERS; // that policy stops some browsers from showing a PDF
    return new Response(r.bytes, { headers: { ...safe, 'content-type': 'application/pdf', 'cache-control': 'no-store', 'content-disposition': `inline; filename="Hisaab.pdf"; filename*=UTF-8''${encodeURIComponent(r.name)}` } });
  }
  async function route(req, ip) {
    const path = new URL(req.url).pathname, at = `${req.method} ${path}`;
    if (at === 'GET /api/health') return json({ ok: true });
    if (at === 'GET /api/me') {
      const w = await service.whoIs(sessionOf(req), 'session'), me = w && await service.me(w.userId);
      return json(me ? { signedIn: true, ...me } : { signedIn: false, needsCode: !!accessCode });
    }
    if (at === 'GET /api/updates') { // new messages from family members
      const w = await service.whoIs(sessionOf(req), 'session'); if (!w) throw fail(401, 'Please start again.');
      return json(await service.updates(w.userId, Math.max(0, parseInt(new URL(req.url).searchParams.get('after'), 10) || 0)));
    }
    if (at === 'GET /api/report') { // a PDF of the signed-in person's own expenses
      const w = await service.whoIs(sessionOf(req), 'session'); if (!w) throw fail(401, 'Please start again.');
      return pdf(w, req);
    }
    if (at === 'POST /api/session') {
      const b = await body(req);
      if (accessCode) {
        const l = limiter?.(ip);
        if (l && !l.allowed) throw fail(429, 'Too many tries. Please wait 10 minutes.');
        if (!timingSafeEqual(sha(String(b.code || '')), sha(accessCode))) { l?.wrong(); throw fail(403, 'That access code is not right.'); }
      }
      const r = await service.signIn({ phone: b.phone, pin: b.pin }); // without a PIN this only says what to ask next
      return r.token ? json({ ok: true }, { 'set-cookie': cookie(r.token, 30 * 86400) }) : json(r);
    }
    if (path.startsWith('/api/dashboard')) {
      const w = await service.whoIs(bearerOf(req), 'dashboard');
      if (!w) throw fail(401, 'This link has expired. Type "dashboard" in the chat to get a new one.');
      if (at === 'GET /api/dashboard/report') return pdf(w, req);
      if (at === 'GET /api/dashboard') return json(await service.dashboard(w));
      if (at === 'POST /api/dashboard') { const b = await body(req); return json(await service.edit(w, b.op, b.data || {})); }
    }
    if (['POST /api/message', 'POST /api/pin', 'DELETE /api/me', 'DELETE /api/session'].includes(at)) {
      const b = await body(req), w = await service.whoIs(sessionOf(req), 'session'); // asking for JSON also blocks forms on other sites
      if (!w) throw fail(401, 'Please start again.');
      if (at === 'POST /api/message') return json({ replies: await service.message(w.userId, b) });
      if (at === 'POST /api/pin') { await service.setPin(w.userId, b.pin); return json({ ok: true }); }
      if (at === 'DELETE /api/me') await service.erase(w.userId); else await service.signOut(sessionOf(req));
      return json({ ok: true }, { 'set-cookie': cookie('', 0) });
    }
    throw fail(404, 'Not found.');
  }
  return async (req, ip) => { try { return await route(req, ip); } catch (e) { return failed(e); } };
}
