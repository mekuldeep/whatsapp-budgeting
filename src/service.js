// Everything the product does, with no knowledge of HTTP or of where data is kept (that is the store). The web API uses it now; a WhatsApp webhook can call the same functions.
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import * as E from './core/engine.js';
import { IMAGE_TYPES, AUDIO_TYPES } from './ai/gemini.js';

const hash = t => createHash('sha256').update(t).digest('hex');
export const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
const SESSION_DAYS = 30, PER_MINUTE = 30;

// prefix: put before every secret this service gives out (Cloudflare uses it to find the account). shift: milliseconds to add so that the
// engine sees Indian time where the server's own clock cannot be set to it.
export function createService({ store, ai, aiDailyLimit = 50, clock = () => new Date(), prefix = '', shift = 0 }) {
  const indian = () => new Date(clock().getTime() + shift);
  const newToken = (kind, expires, secret = randomBytes(24).toString('base64url')) => ({ value: prefix + secret, row: { hash: hash(prefix + secret), kind, expires } });
  async function whoIs(value, kind) {
    if (typeof value !== 'string' || !value || value.length > 100) return null;
    const r = await store.findToken(hash(value), kind);
    return r && r.expires > clock() ? r : null;
  }
  // Every session gets a new account. Typing someone's number never opens their data.
  async function startWeb(phone) {
    const clean = String(phone || '').replace(/\D/g, '');
    if (clean.length !== 10) throw fail(400, 'Enter a 10-digit test number.');
    const t = newToken('session', new Date(clock().getTime() + SESSION_DAYS * 864e5));
    await store.createUser(randomUUID(), clean, t.row, clock());
    return t.value;
  }
  // Loads the account, lets fn change it, saves the changes.
  async function change(userId, fn) {
    const now = indian(), stamp = now.toISOString();
    const r = await store.change(userId, s => {
      const out = fn(s, now);
      if (shift) for (const x of [...s.entries, ...s.transfers]) if (x.at === stamp) x.at = new Date(now.getTime() - shift).toISOString();
      return { out, tokens: s.links.splice(0).map(l => newToken('dashboard', new Date(l.exp - shift), l.token).row) };
    });
    if (!r) throw fail(401, 'Please start again.');
    return r.out;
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
      if (!r.needAI) return r.replies;
      try { await takeAI(userId, 'text'); const it = await ai.text(r.state, m.text, now); return [...r.replies, ...(await change(userId, s => E.handleIntent(s, it, now).replies))]; }
      catch (e) { if (e.status) throw e; const f = aiReply(e, 'text'); return [...r.replies, f.text ? f : r.fallback]; }
    }
    const state = await store.load(userId); if (!state) throw fail(401, 'Please start again.');
    let it; const job = m.type === 'image' ? 'bill' : 'voice';
    try { await takeAI(userId, job); it = await ai[job](state, m.mime, m.data, now); } catch (e) { return [aiReply(e, m.type)]; }
    if (m.type === 'image') return it.intent === 'bill' ? change(userId, s => E.handleIntent(s, it, now, 'bill').replies) : [{ text: 'That does not look like a bill. Send a clearer photo, or type it, such as "dinner 450".' }];
    if (!it.heard) return [{ text: 'I could not hear that clearly. Please try again.' }];
    // What was heard goes through the same rules as typed text, so it can answer a question the bot just asked.
    const said = { text: `“${it.heard.replace(/[*“”]/g, '')}”` };
    const r = await change(userId, s => { const x = E.handleText(s, it.heard, now, 'voice'); return { ...x, state: structuredClone(s) }; }), out = [said, ...r.replies];
    if (!r.needAI) return out;
    try {
      if (it.heardOnly) { await takeAI(userId, 'text'); it = await ai.text(r.state, it.heard, now); }
      return [...out, ...(await change(userId, s => E.handleIntent(s, it, now, 'voice').replies))];
    } catch (e) { if (e.status) throw e; const f = aiReply(e, 'text'); return [...out, f.text ? f : r.fallback]; }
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
      await store.finish(userId, m.id, replies.map(({ link, ...r }) => (link ? { ...r, link: { title: link.title, old: true } } : r)));
      return replies;
    } catch (e) { try { await store.drop(userId, m.id); } catch { /* the first error matters more */ } throw e; }
  }
  async function me(userId) {
    const m = await store.me(userId);
    return m && { phone: m.phone, voice: !!ai?.voice, bills: !!ai?.bill, history: m.history };
  }
  const books = s => ({ budgets: s.budgets, entries: s.entries, transfers: s.transfers });
  const dashboard = async w => ({ ...books(await store.load(w.userId)), expires: w.expires.toISOString() });
  const edit = (w, op, a = {}) => change(w.userId, (s, now) => {
    const result = E.applyEdit(s, op, a, now);
    if (result === 'unknown') throw fail(400, 'Unknown change.');
    return { result, ...books(s) };
  });
  const erase = userId => store.erase(userId);
  const signOut = value => store.dropToken(hash(String(value)));
  return { startWeb, whoIs, message, me, dashboard, edit, erase, signOut };
}
