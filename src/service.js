// Everything the product does, with no knowledge of HTTP. The web API uses it now; a WhatsApp webhook can call the same functions.
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import * as E from './core/engine.js';
import { loadState, saveState, snapshot } from './store.js';
import { IMAGE_TYPES, AUDIO_TYPES } from './ai/gemini.js';

const hash = t => createHash('sha256').update(t).digest('hex');
export const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
const SESSION_DAYS = 30, PER_MINUTE = 30;

export function createService({ db, ai, aiDailyLimit = 50, clock = () => new Date() }) {
  const token = async (q, userId, kind, expires, value = randomBytes(24).toString('base64url')) => {
    await q('insert into tokens (hash, user_id, kind, expires_at) values ($1,$2,$3,$4::timestamptz)', [hash(value), userId, kind, expires.toISOString()]);
    return value;
  };
  async function whoIs(value, kind) {
    if (typeof value !== 'string' || !value || value.length > 100) return null;
    const [r] = await db.query('select user_id, expires_at from tokens where hash = $1 and kind = $2', [hash(value), kind]);
    return r && new Date(r.expires_at) > clock() ? { userId: r.user_id, expires: new Date(r.expires_at) } : null;
  }
  // Every session gets a new account. Typing someone's number never opens their data.
  async function startWeb(phone) {
    const id = randomUUID(), clean = String(phone || '').replace(/\D/g, '');
    if (clean.length !== 10) throw fail(400, 'Enter a 10-digit test number.');
    return db.tx(async q => {
      await q("insert into users (id, channel, channel_id, phone) values ($1, 'web', $2, $3)", [id, randomUUID(), clean]);
      await q('delete from tokens where expires_at < $1::timestamptz', [clock().toISOString()]);
      return token(q, id, 'session', new Date(clock().getTime() + SESSION_DAYS * 864e5));
    });
  }
  // Loads the account, lets fn change it, saves the changes. The row lock keeps two messages from overwriting each other.
  const change = (userId, fn) => db.tx(async q => {
    const s = await loadState(q, userId, true);
    if (!s) throw fail(401, 'Please start again.');
    const before = snapshot(s), out = await fn(s, q);
    for (const l of s.links) await token(q, userId, 'dashboard', new Date(l.exp), l.token);
    await saveState(q, userId, before, s);
    return out;
  });
  async function takeAI(userId) {
    if (!ai) throw Object.assign(new Error('no AI'), { code: 'ai_off' });
    const [r] = await db.query(`insert into ai_usage (user_id, day, calls) values ($1, $2::date, 1) on conflict (user_id, day) do update set calls = ai_usage.calls + 1 where ai_usage.calls < $3 returning calls`, [userId, E.dayKey(clock()), aiDailyLimit]);
    if (!r) throw Object.assign(new Error('limit'), { code: 'ai_limit' });
  }
  const aiReply = (e, type) => {
    if (!e.code?.startsWith?.('ai_') && e.name !== 'TimeoutError') console.error('AI error:', e.message);
    if (e.code === 'ai_off') return { text: type === 'text' ? null : 'Reading voice notes and bills is not switched on yet. Please type it, such as "dinner 450".' };
    if (e.code === 'ai_limit') return { text: "You have reached today's limit for voice notes and bills. You can still type, such as \"dinner 450\"." };
    return { text: 'I could not read that just now, so nothing was saved. Please try again, or type it, such as "dinner 450".' };
  };

  async function run(userId, m) {
    const now = clock();
    if (m.type === 'action') return change(userId, s => E.handleAction(s, m.action, now).replies);
    if (m.type === 'text') {
      const r = await change(userId, s => ({ ...E.handleText(s, m.text, now), state: structuredClone(s) }));
      if (!r.needAI) return r.replies;
      try { await takeAI(userId); const it = await ai.text(r.state, m.text, now); return [...r.replies, ...(await change(userId, s => E.handleIntent(s, it, now).replies))]; }
      catch (e) { if (e.status) throw e; const f = aiReply(e, 'text'); return [...r.replies, f.text ? f : r.fallback]; }
    }
    const state = await loadState(db.query, userId); if (!state) throw fail(401, 'Please start again.');
    let it;
    try { await takeAI(userId); it = await ai[m.type === 'image' ? 'bill' : 'voice'](state, m.mime, m.data, now); } catch (e) { return [aiReply(e, m.type)]; }
    if (m.type === 'image') return it.intent === 'bill' ? change(userId, s => E.handleIntent(s, it, now, 'bill').replies) : [{ text: 'That does not look like a bill. Send a clearer photo, or type it, such as "dinner 450".' }];
    if (!it.heard) return [{ text: 'I could not hear that clearly. Please try again.' }];
    // What was heard goes through the same rules as typed text, so it can answer a question the bot just asked.
    return change(userId, s => { const r = E.handleText(s, it.heard, now, 'voice'); return [{ text: `“${it.heard.replace(/[*“”]/g, '')}”`, heard: true }, ...r.replies, ...(r.needAI ? E.handleIntent(s, it, now, 'voice').replies : [])]; });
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
    const [n] = await db.query('select count(*)::int as n from messages where user_id = $1 and created_at > now() - interval \'1 minute\'', [userId]);
    const [old] = await db.query('select replies from messages where user_id = $1 and client_id = $2', [userId, m.id]);
    if (old) { if (old.replies) return old.replies; throw fail(409, 'That message is still being handled.'); }
    if (n.n >= PER_MINUTE) throw fail(429, 'Too many messages. Please wait a minute.');
    const [claimed] = await db.query('insert into messages (user_id, client_id, body) values ($1,$2,$3::jsonb) on conflict do nothing returning client_id', [userId, m.id, JSON.stringify(body)]);
    if (!claimed) throw fail(409, 'That message is still being handled.');
    try {
      const replies = await run(userId, m);
      await db.query('update messages set replies = $3::jsonb where user_id = $1 and client_id = $2', [userId, m.id, JSON.stringify(replies.map(({ link, ...r }) => (link ? { ...r, link: { title: link.title, old: true } } : r)))]);
      return replies;
    } catch (e) { await db.query('delete from messages where user_id = $1 and client_id = $2', [userId, m.id]).catch(() => {}); throw e; }
  }
  async function me(userId) {
    const [u] = await db.query('select phone from users where id = $1', [userId]);
    if (!u) return null;
    const rows = await db.query('select body, replies from messages where user_id = $1 and replies is not null order by seq desc limit 40', [userId]);
    return { phone: u.phone, voiceAndBills: !!ai, history: rows.reverse() };
  }
  const books = s => ({ budgets: s.budgets, entries: s.entries, transfers: s.transfers });
  const dashboard = async w => ({ ...books(await loadState(db.query, w.userId)), expires: w.expires.toISOString() });
  const edit = (w, op, a = {}) => change(w.userId, s => {
    const now = clock(), has = (k, id) => s[k].some(x => x.id === id); let r = 'ok';
    if (op === 'saveBudget') r = E.saveBudget(s, { id: a.id, name: a.name, amount: a.amount, goal: a.goal === true }, now);
    else if (op === 'deleteBudget') has('budgets', a.id) ? E.deleteBudget(s, a.id) : (r = 'invalid');
    else if (op === 'saveEntry') r = a.day > E.dayKey(now) ? 'invalid' : E.saveEntry(s, { id: a.id, item: a.item, amount: a.amount, cat: String(a.cat || '').slice(0, 24), day: a.day });
    else if (op === 'deleteEntry') has('entries', a.id) ? E.deleteEntry(s, a.id) : (r = 'invalid');
    else if (op === 'transfer') r = /^\d{4}-(0[1-9]|1[0-2])$/.test(a.month) && a.month <= E.monthKey(now) && E.findBudget(s, a.to) ? E.doTransfer(s, { from: a.from, to: a.to, amount: +a.amount, month: a.month }, now) : 'invalid';
    else if (op === 'undo') E.undoLast(s);
    else throw fail(400, 'Unknown change.');
    if (r === 'ok') s.pending = null; // an open chat question may no longer match the new amounts
    return { result: r, ...books(s) };
  });
  const erase = userId => db.query('delete from users where id = $1', [userId]);
  const signOut = value => db.query("delete from tokens where hash = $1 and kind = 'session'", [hash(String(value))]);
  return { startWeb, whoIs, message, me, dashboard, edit, erase, signOut };
}
