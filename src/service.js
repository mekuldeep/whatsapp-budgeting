// Everything the product does, with no knowledge of HTTP or of where data is kept (that is the store). The web API uses it now; a WhatsApp webhook can call the same functions.
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import * as E from './core/engine.js';
import { createSignIn } from './signin.js';
import { reportData, cleanReport } from './core/report.js';
import { IMAGE_TYPES, AUDIO_TYPES } from './ai/gemini.js';

const hash = t => createHash('sha256').update(t).digest('hex');
export const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
const SESSION_DAYS = 30, PER_MINUTE = 30;

// prefix: put before every secret this service gives out (Cloudflare uses it to find the account). shift: milliseconds to add so that the
// engine sees Indian time where the server's own clock cannot be set to it.
export function createService({ store, ai, aiDailyLimit = 50, clock = () => new Date(), prefix = '', shift = 0, net = store.net, owners = store.owners, codes = store.codes, send, fonts }) {
  const posting = new Map(); // how many family messages each account still has to send, so most messages need no extra read
  const indian = () => new Date(clock().getTime() + shift);
  const newToken = (kind, expires, secret = randomBytes(24).toString('base64url')) => ({ value: prefix + secret, row: { hash: hash(prefix + secret), kind, expires } });
  async function whoIs(value, kind) {
    if (typeof value !== 'string' || !value || value.length > 100) return null;
    const r = await store.findToken(hash(value), kind);
    return r && r.expires > clock() ? r : null;
  }
  // A session for an account that sign-in has already chosen (see signin.js). It is made when a number is given, and null means there is no such account.
  async function open(userId, { phone, name, email }) {
    const t = newToken('session', new Date(clock().getTime() + SESSION_DAYS * 864e5)), known = s => { if (name) s.user.name = name; s.user.email = email; return { out: null, tokens: [] }; };
    if (await store.change(userId, s => ({ ...known(s), tokens: [t.row] }))) return t.value;
    if (!phone) return null;
    await store.createUser(userId === 'me' ? randomUUID() : userId, phone, t.row, clock()); await store.change(userId, known);
    if (net) for (const ev of [...await net.join(phone, net.address(userId)), ...(email ? await net.take('email:' + email) : [])]) await receive(userId, ev); // requests that were waiting for this number or email
    return t.value;
  }
  async function addEmail(userId, b) {
    const u = (await store.load(userId))?.user; if (!u) throw fail(401, 'Please start again.');
    const r = await auth.addEmail(b, net.address(userId), u.phone); if (r.email) await change(userId, s => { s.user.email = r.email; }); return r.email ? { ok: true } : r;
  }
  // Loads the account, lets fn change it, saves the changes.
  async function change(userId, fn) {
    const now = indian();
    const r = await store.change(userId, s => {
      const out = fn(s, now); posting.set(userId, s.outbox?.length || 0);
      if (shift) for (const x of [...s.entries, ...s.transfers]) { const at = Date.parse(x.at); if (at > clock().getTime() + 60000) x.at = new Date(at - shift).toISOString(); } // anything "in the future" still has Indian clock time
      return { out, tokens: s.links.splice(0).map(l => newToken('dashboard', new Date(l.exp - shift), l.token).row) };
    });
    if (!r) throw fail(401, 'Please start again.');
    return r.out;
  }
  // Something from another person: it changes this account and shows up in its chat. The same delivery twice does nothing.
  async function receive(userId, ev) {
    let r; try { r = await change(userId, (s, now) => E.receive(s, ev, now)); } catch (e) { if (e.status === 401) return false; throw e; }
    r = E.compact(r); if (r.length) await store.note(userId, 'note-' + ev.id, r);
    if (posting.get(userId) > 0 && !busy.has(userId)) await flush(userId); // an accepted request sends the split that waited for it
    return true;
  }
  const emailOwner = async email => (await owners.get('email:' + email))?.account || null;
  // The person typed the email of someone they are not connected with: the engine continues once it knows whether that email has an account.
  const withFound = async (userId, r) => (r.find ? [...r.replies, ...await (async () => { const at = await emailOwner(r.find); return change(userId, (s, now) => E.found(s, r.find, at, now)); })()] : r.replies);
  // Someone opened an invite link and is signed in: the request that waits under its code comes to them.
  async function join(userId, code) {
    if (typeof code !== 'string' || !/^[0-9a-f]{16}$/.test(code)) throw fail(400, 'This invite link is not complete.');
    const me = net.address(userId), evs = await net.take('invite:' + code); for (const ev of evs) { if (ev.account === me) { await net.hold('invite:' + code, ev); throw fail(400, 'This is your own invite link. Share it with the other person.'); } await receive(userId, ev); }
    return { ok: true };
  }
  // Delivers what this account has for other people. Anything that fails stays in the outbox and goes with the next try.
  const busy = new Set(); // accounts that are delivering now: something that comes back meanwhile waits for that delivery to end
  async function flush(userId, waiting) {
    busy.add(userId); let all; try { all = await deliver(userId, waiting); } finally { busy.delete(userId); }
    return all && !waiting && posting.get(userId) > 0 ? flush(userId) : all;
  }
  async function deliver(userId, waiting) {
    if (!net || (!waiting && posting.get(userId) === 0)) return true; const list = waiting || (await store.load(userId))?.outbox || [], done = []; if (!list.length) return true;
    const me = net.address(userId), { phone, email } = (await store.load(userId))?.user || {};
    for (const { to, ...rest } of list) {
      const ev = { ...rest, account: me, phone, email };
      try { const at = to.account || (to.email ? await emailOwner(to.email) : await net.find(to.phone)); if (at) await (net.send ? net.send(at, ev) : receive(at, ev)); else if (to.email) { await net.hold('email:' + to.email, ev); await net.hold('invite:' + ev.code, ev); } else await net.hold(to.phone, ev); done.push(ev.id); } catch (e) { console.error('Family message not delivered yet:', e.message); break; }
    }
    if (done.length) await store.change(userId, s => { s.outbox = s.outbox.filter(x => !done.includes(x.id)); posting.set(userId, s.outbox.length); return { out: null, tokens: [] }; });
    return done.length === list.length;
  }
  async function takeAI(userId, job) {
    if (!ai?.[job]) throw Object.assign(new Error('no AI'), { code: 'ai_off' });
    if (!await store.takeCall(userId, E.dayKey(indian()), aiDailyLimit)) throw Object.assign(new Error('limit'), { code: 'ai_limit' });
  }
  const aiReply = (e, type) => {
    if (!e.code?.startsWith?.('ai_') && e.name !== 'TimeoutError') console.error('AI error:', e.message);
    if (e.code === 'ai_failed') console.error(e.message);
    if (e.code === 'ai_off') return { text: type === 'text' ? null : 'Reading voice notes and bills is not switched on yet. Please type it, such as "dinner 450".' };
    if (e.code === 'ai_limit') return { text: "You have reached today's limit for voice notes and bills. You can still type, such as \"dinner 450\"." };
    return { text: 'I could not read that just now, so nothing was saved. Please try again, or type it, such as "dinner 450".' };
  };

  async function run(userId, m) {
    const now = indian();
    if (m.type === 'action') return change(userId, s => E.handleAction(s, m.action, now).replies);
    if (m.type === 'text') {
      const r = await change(userId, s => ({ ...E.handleText(s, m.text, now), state: structuredClone(s) }));
      if (!r.needAI) return withFound(userId, r);
      try { await takeAI(userId, 'text'); const it = await ai.text(r.state, m.text, now); if (r.useful && ['unknown', 'offtopic', 'chat'].includes(it.intent)) return [...r.replies, r.fallback]; return [...r.replies, ...(await change(userId, s => E.handleIntent(s, it, now).replies))]; }
      catch (e) { if (e.status) throw e; const f = aiReply(e, 'text'); return [...r.replies, f.text && !r.useful ? f : r.fallback]; }
    }
    const state = await store.load(userId); if (!state) throw fail(401, 'Please start again.');
    let it; const job = m.type === 'image' ? 'bill' : 'voice';
    try { await takeAI(userId, job); it = await ai[job](state, m.mime, m.data, now); } catch (e) { return [aiReply(e, m.type)]; }
    if (m.type === 'image') return it.intent === 'bill' ? change(userId, s => E.handleIntent(s, it, now, 'bill').replies) : [{ text: 'That does not look like a bill. Send a clearer photo, or type it, such as "dinner 450".' }];
    if (!it.heard) return [{ text: 'I could not hear that clearly. Please try again.' }];
    // What was heard goes through the same rules as typed text, so it can answer a question the bot just asked.
    const said = { text: `“${it.heard.replace(/[*“”]/g, '')}”` };
    const r = await change(userId, s => { const x = E.handleText(s, it.heard, now, 'voice'); return { ...x, state: structuredClone(s) }; }), out = [said, ...await withFound(userId, r)];
    if (!r.needAI) return out;
    try {
      if (it.heardOnly) { await takeAI(userId, 'text'); it = await ai.text(r.state, it.heard, now); }
      return [...out, ...(await change(userId, s => E.handleIntent(s, it, now, 'voice').replies))];
    } catch (e) { if (e.status) throw e; const f = aiReply(e, 'text'); return [...out, f.text && !r.useful ? f : r.fallback]; }
  }

  function check(m) {
    if (!m || typeof m !== 'object' || !/^[\w.:=-]{8,200}$/.test(m.id || '')) throw fail(400, 'Bad message.');
    if (m.type === 'text' && typeof m.text === 'string' && m.text.trim() && m.text.length <= 1000) return { id: m.id, type: 'text', text: m.text.trim() };
    if (m.type === 'action' && typeof m.action === 'string' && m.action.length <= 60) return { id: m.id, type: 'action', action: m.action, title: String(m.title || '').slice(0, 40) };
    if (m.type === 'image' || m.type === 'audio') {
      const mime = String(m.mime || '').split(';')[0].toLowerCase();
      if (!(m.type === 'image' ? IMAGE_TYPES : AUDIO_TYPES).includes(mime)) throw fail(415, 'That file type is not supported.');
      if (typeof m.data !== 'string' || !m.data || m.data.length > 4e6 || !/^[A-Za-z0-9+/]+=*$/.test(m.data)) throw fail(413, 'That file is too large or damaged.');
      return { id: m.id, type: m.type, mime, data: m.data };
    }
    throw fail(400, 'Bad message.');
  }
  async function message(userId, raw) {
    const m = check(raw), { data, ...body } = m; // photos and recordings are used once and not stored
    const c = await store.begin(userId, m.id, body, PER_MINUTE);
    if (c.replies) return c.replies;
    if (c.busy) throw fail(409, 'That message is still being handled.');
    if (c.many) throw fail(429, 'Too many messages. Please wait a minute.');
    try {
      const replies = E.compact(await run(userId, m)).map(r => (r.link?.token ? { ...r, link: { ...r.link, token: prefix + r.link.token } } : r));
      if (!replies.length) replies.push({ text: 'Something went wrong and I have no answer to that. Please send it again.' }); // the chat never stays silent
      await flush(userId);
      await store.finish(userId, m.id, replies.map(({ link, ...r }) => (link ? { ...r, link: { title: link.title, old: true } } : r)));
      return replies;
    } catch (e) { try { await store.drop(userId, m.id); } catch { /* the first error matters more */ } throw e; }
  }
  async function me(userId) {
    const m = await store.me(userId);
    return m && { phone: m.phone, email: !!(await store.load(userId))?.user.email, voice: !!ai?.voice, bills: !!ai?.bill, history: m.history };
  }
  const books = s => ({ budgets: s.budgets, entries: s.entries, transfers: s.transfers });
  const dashboard = async w => ({ ...books(await store.load(w.userId)), expires: w.expires.toISOString() });
  const edit = (w, op, a = {}) => change(w.userId, (s, now) => {
    const result = E.applyEdit(s, op, a, now);
    if (result === 'unknown') throw fail(400, 'Unknown change.');
    return { result, ...books(s) };
  }).then(async r => { await flush(w.userId); return r; });
  const erase = async userId => {
    const s = net && await store.load(userId); if (s) { const left = (s.family || []).filter(f => f.account).map(f => ({ id: randomUUID(), type: 'left', to: { account: f.account }, name: s.user.name || '' })); if (left.length) await flush(userId, left); await net.leave(s.user.phone, net.address(userId)); if (s.user.email) await net.leave('email:' + s.user.email, net.address(userId)); }
    return store.erase(userId);
  };
  const updates = async (userId, after) => ({ notes: await store.notes(userId, after) });
  // The file is made when it is opened, so nothing extra is stored.
  async function report(userId, raw) {
    const q = cleanReport(raw); if (!q || !fonts) throw fail(400, 'That report cannot be made.');
    const s = await store.load(userId); if (!s) throw fail(401, 'Please start again.');
    const d = reportData(s, q, indian()), { makePdf } = await import('./report/pdf.js'); return { name: d.file, bytes: await makePdf(d, await fonts()) };
  }
  const signOut = value => store.dropToken(hash(String(value)));
  const auth = createSignIn({ owners, codes, send, open, newId: randomUUID });
  return { signIn: auth.signIn, addEmail, join, open, whoIs, message, receive, flush, updates, posting, me, report, dashboard, edit, erase, signOut };
}
