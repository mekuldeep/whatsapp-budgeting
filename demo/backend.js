// The practice page with no server: the engine runs in the browser, Claude reads bills and unclear text, and data is private to the viewer.
// Used only for the private claude.ai page, in place of public/backend.js.
import * as E from './engine.js';
import { mountDashboard } from './dashboard.js';
import { reportData } from './report.js';
export const demo = true;
const now = () => new Date(), cap = n => (window.claude?.use ? window.claude.use(n).catch(() => null) : Promise.resolve(null)), KEY = 'hisaab-practice-v1';
const err = (status, m) => Object.assign(new Error(m), { status });
let state = null, history = [], doc = null, saving = null, again = false;
const sample = cap('sample'), dictation = cap('dictation');

function fromSaved(raw) {
  try {
    const d = JSON.parse(raw); if (d?.signedOut) return true; if (d?.state?.v !== 1) return false; state = d.state; history = d.history || [];
    if (!d.history) for (const { me, text, note, wait, ...r } of d.msgs || []) { // chats saved by the first version of this page
      if (me) history.push({ body: { type: note === 'Bill photo' ? 'image' : note === 'Voice note' ? 'audio' : 'text', text }, replies: [], at: now().toISOString() }); else history.at(-1)?.replies.push({ text, ...r });
    }
    return true;
  } catch { return false; }
}
function save() {
  const data = JSON.stringify(state ? { state, history: history.slice(-40) } : { signedOut: true });
  try { localStorage.setItem(KEY, data); } catch { /* private window */ }
  if (!doc) return; if (saving) { again = true; return; }
  saving = doc.set({ data }).catch(() => {}).finally(() => { saving = null; if (again) { again = false; save(); } });
}
const load = (async () => {
  let ok = false; try { ok = fromSaved(localStorage.getItem(KEY)); } catch { /* private window */ }
  const cloud = (async () => {
    const [db, user] = await Promise.all([cap('db'), cap('user')]), id = db && user && await user.id().catch(() => null); if (!id) return;
    const d = db.doc('data/users/' + id + '/main'), s = await d.get(); if (s.metadata?.fromCache && !s.exists) return; if (s.exists && fromSaved(s.data().data)) ok = true; doc = d;
  })().catch(() => {});
  await Promise.race([cloud, new Promise(r => setTimeout(r, 4000))]);
  if (!ok) { state = E.sampleState(now()); history = []; }
})();

async function ask(prompt, images) {
  const s = await sample; if (!s || (images && !(await s.limits()).images)) throw { code: 'none' };
  const c = new AbortController(), t = setTimeout(() => c.abort(), 60000); try { return await s.json(prompt, { signal: c.signal, modelTier: 'default', cache: false, ...(images && { images }) }); } finally { clearTimeout(t); }
}
const why = (e, bill) => (e?.code === 'rate_limited' ? 'The AI has reached its usage limit. Try again in a few minutes.' : ['none', 'not_granted'].includes(e?.code) ? (bill ? 'Bill reading is not available here. Type it instead, such as "dinner 450".' : null) : 'The AI did not answer, so nothing was saved. Try again.');
// There is only one person here, so family members are played by the page: they accept, and answer a shared expense or a payment.
const label = (name, r) => ({ ...r, text: `(What ${name} sees)\n${r.text}`, buttons: undefined, list: undefined });
function family() {
  const out = [];
  for (let n = 0; n < 6 && state.outbox?.length; n++) for (const { to, ...ev } of state.outbox.splice(0)) {
    const email = to.email || String(to.account).replace('demo-', ''), account = 'demo-' + email, f = state.family.find(x => x.email === email), name = f?.name || 'They', back = b => out.push(...E.receive(state, { id: crypto.randomUUID(), account, email, name, ...b }, now()));
    const seen = { invite: `${ev.name} wants to ${ev.split ? 'split a bill' : 'connect'} with you. [Accept] [Decline]`, share: `*${ev.name}* shared an expense with you: ${ev.item}\nYour part: *${E.rupees(ev.amount || 0)}* of ${E.rupees(ev.total || 0)}${ev.note ? `\n${ev.name} says: “${ev.note}”` : ''}`, note: `*${ev.name}*: “${ev.note}”` }[ev.type];
    if (seen) out.push(label(name, { text: seen }));
    if (ev.type === 'invite') back({ type: 'accepted', code: ev.code, name: '' }); else if (ev.type === 'claim') back({ type: 'settled', amount: ev.amount });
  }
  return out;
}
async function handle(m) {
  if (m.type === 'action') return E.handleAction(state, m.action, now()).replies;
  if (m.type === 'image') {
    try { const x = await ask(E.billPrompt(state, now()), [new Blob([Uint8Array.from(atob(m.data), c => c.charCodeAt(0))], { type: m.mime })]); return E.cleanIntent(x).intent === 'bill' ? E.handleIntent(state, x, now(), 'bill').replies : [{ text: 'That does not look like a bill. Send a clearer photo, or type it, such as "dinner 450".' }]; } catch (e) { return [{ text: why(e, true) }]; }
  }
  const text = m.type === 'audio' ? m.heard : m.text, r = E.handleText(state, text, now(), m.type === 'audio' ? 'voice' : 'text'), out = [...(m.type === 'audio' ? [{ text: `“${text.replace(/[*“”]/g, '')}”` }] : []), ...r.replies];
  if (r.find) return [...out, ...E.found(state, r.find, 'demo-' + r.find, now())];
  if (!r.needAI) return out;
  try { return [...out, ...E.handleIntent(state, await ask(E.textPrompt(state, text, now())), now(), m.type === 'audio' ? 'voice' : 'text').replies]; } catch (e) { const t = why(e); return [...out, t && !r.useful ? { text: t } : r.fallback]; }
}
const books = () => ({ budgets: state.budgets, entries: state.entries, transfers: state.transfers, expires: null });
export async function api(method, path, body = {}) {
  await load; const at = method + ' ' + path;
  if (at === 'GET /api/me') return state ? { signedIn: true, sample: state.user.id === 'sample', phone: state.user.id === 'sample' ? 'Sample account' : state.user.id, history: structuredClone(history) } : { signedIn: false };
  if (at === 'POST /api/session') {
    if (!body.sample) { const make = body.name !== undefined || body.phone !== undefined, n = make ? String(body.phone || '').replace(/\D/g, '') : '9000000000'; if (make && !/\p{L}/u.test(body.name || '')) throw err(400, 'Enter your name.'); if (n.length !== 10) throw err(400, 'Enter a 10-digit mobile number.'); if (!/^\S+@\S+\.\S{2,}$/.test(String(body.email || '').trim())) throw err(400, 'Enter your email.'); if (body.otp === undefined) return { next: 'otp' }; if (body.otp !== '123456') throw err(403, 'That code is not right. The practice OTP is 123456.'); state = E.newState(n, now()); if (make) state.user.name = body.name.trim().slice(0, 24); }
    else state = E.sampleState(now());
    history = []; save(); return { ok: true };
  }
  if (!state) throw err(401, 'Start again.');
  if (at === 'POST /api/message') { const replies = E.compact([...await handle(body), ...family()]), { data, id, ...b } = body; history.push({ body: b, replies: replies.map(({ link, ...r }) => (link ? { ...r, link: { title: link.title, old: true } } : r)), at: now().toISOString() }); save(); return { replies: structuredClone(replies) }; }
  if (at === 'GET /api/dashboard') return structuredClone(books());
  if (at === 'POST /api/dashboard') { const result = E.applyEdit(state, body.op, body.data || {}, now()); save(); return { result, ...structuredClone(books()) }; }
  if (at === 'DELETE /api/session') { state = null; history = []; save(); return { ok: true }; }
  throw err(404, 'Not found.');
}
// Makes the PDF in the browser. The page may only save files through Claude, so visitors without that get a message.
export async function openFile(f) {
  try {
    const save = await cap('downloads'); if (!save) return 'PDF download is not available in this view.';
    const { makePdf, fonts } = await import('./pdf.js'), bytes = await makePdf(reportData(state, f.q, now()), fonts);
    await save.save({ filename: f.name.replace(/[^\w.-]+/g, '-'), data: new Blob([bytes], { type: 'application/pdf' }) }); return null;
  } catch (e) { return /declin|denied|cancel/i.test(`${e.code} ${e.message}`) ? null : 'The PDF could not be saved. Please try again.'; }
}
export function openLink(token) {
  if (!E.linkValid(state, token, now())) return 'That link has expired. Type "dashboard" to get a new one.';
  const box = document.createElement('div'); box.className = 'linkview'; box.innerHTML = '<header class="linkbar"><b>Private dashboard</b><button>Back to chat</button></header><main></main>'; document.body.append(box);
  const close = () => box.remove(), expired = () => !state || !E.linkValid(state, token, now()); box.querySelector('button').onclick = close; box.querySelector('button').focus();
  mountDashboard(box.querySelector('main'), async (op, data) => { if (expired()) { close(); throw err(401, 'This link has expired.'); } return api('POST', '/api/dashboard', { op, data }); }, async q => { if (expired()) { close(); throw err(401, 'This link has expired.'); } return openFile({ name: reportData(state, q, now()).file, q }); })(books());
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches) box.animate([{ transform: 'translateX(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  return '';
}
let said = '', sink = null, wired = false; // the page turns speech into text itself, so no recording is made
export async function voice({ onText, onLevel }) {
  const d = await dictation; if (!d) throw new Error('Voice is not available here. Use Chrome or the updated Claude desktop app, or type your message.');
  if (!wired) { wired = true; d.onPartial(({ text }) => sink?.(said + text)); d.onFinal(({ text }) => { said += text + ' '; sink?.(said); }); }
  said = ''; let last = ''; sink = t => { last = t; onText(t); onLevel(.35 + Math.random() * .6); };
  try { await d.start(); } catch (e) { sink = null; throw new Error(e?.code === 'not_granted' ? 'The microphone is not allowed here. Type your message instead.' : 'The microphone did not start. Try again.'); }
  const end = async () => { try { await d.stop(); } catch { /* already stopped */ } sink = null; };
  return { cancel: end, stop: async () => { await end(); const heard = (said.trim() || last.trim()).slice(0, 500); return heard ? { type: 'audio', heard } : null; } };
}
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ draft: document.getElementById('text').value })); if (hot?.data?.draft) { const t = document.getElementById('text'); t.value = hot.data.draft; queueMicrotask(() => t.dispatchEvent(new Event('input'))); }
document.getElementById('bar').append(document.createElement('claude-share'));
