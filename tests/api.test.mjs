import { randomUUID } from 'node:crypto';
import { issue, verify } from '../src/signin.js';
import { brevo, gmail, mailer } from '../src/email.js';
import { fakeGmail } from './fake-gmail.mjs';
import net from 'node:net';
import { Duplex } from 'node:stream';
import { fonts } from '../src/report/fonts.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.TZ = 'Asia/Kolkata';
const { openDb, migrate } = await import('../src/db.js');
const { pgStore } = await import('../src/store.js');
const { createService } = await import('../src/service.js');
const { createHandler, listen } = await import('../src/server.js');

const mails = []; let db, server, url, n = 0, time = null, delay = 0, answer = {};
const wait = async () => { if (delay) await new Promise(r => setTimeout(r, delay)); if (answer.error) throw answer.error; return answer; };
const ai = { text: wait, bill: wait, voice: wait };
before(async () => {
  db = await openDb({ databaseUrl: process.env.TEST_DATABASE_URL, dataDir: 'memory://' }); await migrate(db); await migrate(db); // TEST_DATABASE_URL must point to an empty test database
  const service = createService({ store: pgStore(db), ai, fonts, aiDailyLimit: 4, send: async (to, code) => { if (to.startsWith('bounce')) throw new Error('no such mailbox'); mails.push({ to, code }); }, clock: () => time || new Date() });
  server = await listen(createHandler({ service, perAddress: 1e6 }), 0); url = 'http://127.0.0.1:' + server.address().port;
});
after(async () => { server.close(); server.closeAllConnections(); await db.close(); });
const call = async (method, path, body, headers = {}) => { const r = await fetch(url + path, { method, headers: { ...(body && { 'content-type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], raw: r.headers.get('set-cookie'), ...(await r.json().catch(() => ({}))) }; };
let numbers = 0; const step = (phone, more) => call('POST', '/api/session', { name: 'Tester', phone, email: phone + '@example.com', ...more }), codeFor = to => mails.findLast(m => m.to === to)?.code;
// Signs in like a person does. The wait between two codes is skipped by clearing it.
const user = async (phone = String(8000000000 + numbers++), more) => {
  const email = (more?.email || phone + '@example.com').trim().toLowerCase(); await db.query('delete from codes where email = $1', [email]); let go = x => step(phone, { ...more, ...x }), a = await go(); if (/already has an account/.test(a.error)) { go = x => call('POST', '/api/session', { email, ...x }); a = await go(); } assert.equal(a.next, 'otp', JSON.stringify(a));
  const r = await go({ otp: codeFor(email) }); assert.equal(r.status, 200, JSON.stringify(r)); return { cookie: r.cookie };
};
const send = (h, m, id = 'message-' + n++) => call('POST', '/api/message', { id, ...(typeof m === 'string' ? { type: 'text', text: m } : m) }, h);
const text = r => r.replies.map(x => x.text).join('\n');

test('name, number and email are required, and then the code from the email', async () => {
  const p = '9000000000', to = p + '@example.com'; for (const more of [{ name: '' }, { name: '123' }, { name: undefined }, { phone: '12' }, { phone: '' }, { email: '' }, { email: undefined }, { email: 'not an email' }, { email: 'a@b.com, c@d.com' }]) assert.equal((await step(p, more)).status, 400, JSON.stringify(more));
  const n = mails.length, first = await step(p); assert.equal(first.next, 'otp'); assert.equal(first.cookie, undefined); assert.equal(mails.length, n + 1); assert.match(codeFor(to), /^\d{6}$/); assert.ok(!JSON.stringify(first).includes(codeFor(to)));
  assert.equal((await step(p)).next, 'otp'); assert.equal(mails.length, n + 1); // asked again at once: the same code still works
  const code = codeFor(to), bad = code === '000000' ? '000001' : '000000'; assert.equal((await step(p, { otp: bad })).status, 403); assert.equal((await step(p, { otp: '' })).status, 403); const ok = await step(p, { otp: code }); assert.match(ok.raw, /HttpOnly; SameSite=Strict/); assert.equal((await call('POST', '/api/session', { email: to, otp: code })).status, 403); // works once
  assert.equal((await call('GET', '/api/me')).signedIn, false); assert.equal((await send({}, 'coffee 10')).status, 401); assert.equal((await step('9000000009', { email: 'bounce@example.com' })).status, 502);
  const [c] = await db.query('select body from codes where email = $1', [to]); assert.ok(!JSON.stringify(c).includes(code));
});
test('signing in needs only the email, and creating an account needs a new one', async () => {
  const p = '9222222221', email = p + '@example.com', login = more => call('POST', '/api/session', { email, ...more }); let n = mails.length; const none = await login(); assert.equal(none.status, 404); assert.match(none.error, /create one/); assert.equal((await login({ email: '' })).status, 400); assert.equal((await login({ otp: '123456' })).status, 404); assert.equal(mails.length, n);
  const a = await user(p, { name: 'Asha' }); await send(a, 'coffee 70 upi'); n = mails.length; const again = await step(p); assert.equal(again.status, 409); assert.match(again.error, /sign in/); assert.equal(mails.length, n);
  await db.query('delete from codes where email = $1', [email]); assert.equal((await login({ email: ' ' + email.toUpperCase() })).next, 'otp'); const r = await login({ otp: codeFor(email) }); assert.equal(r.status, 200); assert.match(text(await send({ cookie: r.cookie }, 'summary this month')), /₹70/);
  const [u] = await db.query("select meta->'user'->>'name' as name from users where phone = $1", [p]); assert.equal(u.name, 'Asha');
});
test('codes expire, stop after wrong tries and are not sent without limit', () => {
  const t = 1e12, a = issue(null, t), bad = a.code === '000000' ? '000001' : '000000'; assert.equal(verify(a.rec, a.code, t + 9 * 60e3).state, 'ok'); assert.equal(verify(a.rec, a.code, t + 11 * 60e3).state, 'old'); assert.equal(verify(null, '123456', t).state, 'old');
  let rec = a.rec; const got = []; for (let i = 0; i < 5; i++) { const r = verify(rec, bad, t); rec = r.rec; got.push(r.state); } assert.deepEqual(got, ['wrong', 'wrong', 'wrong', 'wrong', 'old']); assert.equal(verify(rec, a.code, t).state, 'old');
  assert.ok(issue(a.rec, t + 1000).wait); let r = a; for (let i = 1; i < 5; i++) { r = issue(r.rec, t + i * 60e3); assert.ok(r.code); } assert.ok(issue(r.rec, t + 5 * 60e3).many); assert.ok(issue(r.rec, t + 62 * 60e3).code);
});
test('messages, budgets and undo are saved between requests', async () => {
  const u = await user(); assert.match(text(await send(u, 'Create a Coffee budget of 1000')), /Welcome[\s\S]*Budget created/); assert.match(text(await send(u, 'coffee 120.50')), /₹879.50 left/);
  await send(u, 'create a new fund called Food'); assert.match(text(await send(u, '5000')), /Food\*, ₹5,000/); assert.match(text(await send(u, 'undo')), /undid the budget/); assert.match(text(await send(u, 'undo')), /undid the last entry/);
  const me = await call('GET', '/api/me', null, u); assert.equal(me.history.length, 6); assert.match(me.phone, /^80/);
});
test('two people with the same number never share data', async () => { const a = await user(), b = await user(); await send(a, 'coffee 999'); assert.match(text(await send(b, 'summary this month')), /No spending/); });
test('the same delivery is handled once; quick messages are all kept', async () => {
  const u = await user(); const a = await send(u, 'coffee 100', 'same-id-0001'), b = await send(u, 'coffee 100', 'same-id-0001'); assert.deepEqual(a.replies, b.replies); assert.match(text(await send(u, 'summary today')), /Total: \*₹100\*/);
  await Promise.all([1, 2, 3, 4, 5, 6].map(x => send(u, 'chai ' + x * 10))); assert.match(text(await send(u, 'summary today')), /Total: \*₹310\*/);
});
test('bills and voice notes', async () => {
  const u = await user(); await send(u, 'Create a Food budget of 5000');
  answer = { intent: 'bill', shop: 'Cafe', amount: 472.5, cat: 'Food', day: undefined }; assert.match(text(await send(u, { type: 'image', mime: 'image/jpeg', data: 'AAAA' })), /₹472.50[\s\S]*₹4,527.50 left/);
  await send(u, 'create a budget called Gym'); answer = { intent: 'unknown', heard: '900' }; assert.match(text(await send(u, { type: 'audio', mime: 'audio/wav', data: 'AAAA' })), /“900”[\s\S]*Gym\*, ₹900/);
  assert.equal((await send(u, { type: 'image', mime: 'image/svg+xml', data: 'AAAA' })).status, 415); assert.equal((await send(u, { type: 'image', mime: 'image/png', data: '<x>' })).status, 413);
  const [m] = await db.query("select count(*)::int as n from messages where body::text like '%AAAA%'"); assert.equal(m.n, 0);
});
test('AI problems never save anything, and the daily limit holds', async () => {
  const u = await user(), pic = { type: 'image', mime: 'image/jpeg', data: 'AAAA' }; answer = { error: Object.assign(new Error('x'), { code: 'ai_busy' }) }; assert.match(text(await send(u, pic)), /nothing was saved/);
  answer = { intent: 'bill', shop: 'A', amount: 10 }; for (let i = 0; i < 3; i++) await send(u, pic); assert.match(text(await send(u, pic)), /today's limit/); assert.match(text(await send(u, 'summary today')), /₹30\*/);
});
test('a message sent while the AI is thinking is not lost', async () => {
  const u = await user(); await send(u, 'hi'); delay = 300; answer = { intent: 'expense', items: [{ item: 'Momos', amount: 80, cat: 'Food', day: undefined }] };
  const slow = send(u, 'bhai woh wala likh lena jo socha tha'); await new Promise(r => setTimeout(r, 80)); await send(u, 'coffee 20'); await slow; delay = 0; assert.match(text(await send(u, 'summary today')), /₹100\*/);
});
test('dashboard link: works, edits, expires and stays private', async () => {
  const u = await user(); await send(u, 'Create a Food budget of 5000'); await send(u, 'lunch 200'); const r = await send(u, 'dashboard'), t = r.replies[0].link.token, h = { authorization: 'Bearer ' + t };
  const d = await call('GET', '/api/dashboard', null, h); assert.equal(d.entries[0].amount, 200); assert.equal(d.undo, undefined);
  const e = await call('POST', '/api/dashboard', { op: 'saveEntry', data: { id: d.entries[0].id, item: 'Lunch', amount: 250, cat: 'Food', day: d.entries[0].day } }, h); assert.equal(e.result, 'ok'); assert.match(text(await send(u, 'how much is left in food')), /₹4,750/);
  assert.equal((await call('POST', '/api/dashboard', { op: 'transfer', data: { from: 'Food', to: 'Nope', amount: 5, month: d.entries[0].day.slice(0, 7) } }, h)).result, 'invalid'); assert.equal((await call('POST', '/api/dashboard', { op: 'drop' }, h)).status, 400);
  assert.equal((await call('GET', '/api/dashboard', null, u)).status, 401); assert.equal((await call('GET', '/api/me', null, { cookie: 'hisaab=' + t })).signedIn, false);
  assert.ok(!JSON.stringify((await call('GET', '/api/me', null, u)).history).includes(t)); assert.ok(!JSON.stringify(await db.query('select * from tokens')).includes(t));
  time = new Date(Date.now() + 15 * 60e3 + 1000); assert.equal((await call('GET', '/api/dashboard', null, h)).status, 401); time = null;
});
test('transfers and budget deletion are stored correctly', async () => {
  const u = await user(); await send(u, 'Create a Food budget of 5000'); await send(u, 'move 2000 from Food to Trip'); await send(u, { type: 'action', action: 'tok', title: 'Confirm' }); assert.match(text(await send(u, 'food budget')), /₹3,000 left/);
  await send(u, 'delete trip budget'); await send(u, { type: 'action', action: 'delok' }); assert.match(text(await send(u, 'food budget')), /₹5,000 left/); await send(u, 'undo'); assert.match(text(await send(u, 'food budget')), /₹3,000 left/);
});
test('deleting an account removes everything', async () => {
  const u = await user(); await send(u, 'coffee 77'); assert.equal((await call('DELETE', '/api/me', {}, u)).status, 200); assert.equal((await call('GET', '/api/me', null, u)).signedIn, false); assert.equal((await db.query('select count(*)::int as n from entries where amount = 77'))[0].n, 0);
});
test('only listed files are served', async () => { for (const p of ['/.env', '/src/config.js', '/..%2f.env', '/constructor']) assert.equal((await call('GET', p)).status, 404); assert.equal((await fetch(url + '/')).status, 200); });
test('Sarvam-style voice: rules read the words first, then the text AI', async () => {
  const u = await user(); let asked = 0; const v = { type: 'audio', mime: 'audio/wav', data: 'AAAA' }, old = { ...ai };
  try {
    ai.text = async () => { asked++; return { intent: 'expense', lang: 'hg', items: [{ item: 'Momos', amount: 80, cat: 'Food' }] }; };
    ai.voice = async () => ({ heard: 'चाय पर 50 रुपये', heardOnly: true }); assert.match(text(await send(u, v)), /₹50/); assert.equal(asked, 0);
    ai.voice = async () => ({ heard: 'bhai woh wala likh lena jo socha tha', heardOnly: true }); assert.match(text(await send(u, v)), /₹80/); assert.equal(asked, 1);
    delete ai.text; assert.match(text(await send(u, v)), /didn't understand|Samajh nahi/); assert.match(text(await send(u, 'summary today')), /₹130\*/);
  } finally { Object.assign(ai, old); }
});

test('family: an invite waits for a new number, and a shared expense reaches the other account', async () => {
  const press = (h, r, title) => send(h, { type: 'action', action: r.replies.flatMap(z => z.buttons || []).find(z => z.title === title).id }), notes = async (h, after = 0) => (await call('GET', '/api/updates?after=' + after, null, h)).notes;
  const m = await user('9812345678', { name: 'Rahul' }), r0 = await send(m, 'add my brother 9856476548@example.com'), code = r0.replies.at(-1).join.code; const v = await user('9856476548'); let got = await notes(v); assert.match(got[0].replies[0].text, /wants to connect with you/); await call('POST', '/api/invite', { code }, v); assert.equal((await notes(v)).length, 1); await press(v, got[0], 'Accept'); assert.match((await notes(m))[0].replies[0].text, /accepted/);
  await send(m, 'electricity bill 5000 upi'); await press(m, await send(m, 'send 50 percent to bhai'), 'Yes, send'); got = await notes(v, got[0].seq); assert.match(got[0].replies[0].text, /Your part: \*₹2,500\*/); assert.match(text(await send(v, 'summary this month')), /₹2,500/);
  assert.equal((await notes(v, got[0].seq)).length, 0); await send(m, 'undo'); assert.match((await notes(v, got[0].seq))[0].replies[0].text, /took back/); const w = await user('9000000001'); assert.equal((await notes(w)).length, 0); assert.equal((await call('GET', '/api/updates?after=0')).status, 401);
});

test('a PDF report opens only for the person it belongs to', async () => {
  const a = await user('9000000011'), b = await user('9000000012'); await send(a, 'chai aur दूध 450 upi'); const r = await send(a, 'send my report'), f = r.replies.at(-1).file; assert.match(f.name, /^Hisaab-.*\.pdf$/);
  const get = async (h, q) => { const x = await fetch(url + '/api/report?' + new URLSearchParams(Object.entries(q).filter(z => z[1])), { headers: h ? { cookie: h.cookie } : {} }); return { status: x.status, type: x.headers.get('content-type'), bytes: Buffer.from(await x.arrayBuffer()) }; };
  const mine = await get(a, f.q); assert.equal(mine.status, 200); assert.equal(mine.type, 'application/pdf'); assert.equal(mine.bytes.subarray(0, 5).toString(), '%PDF-'); assert.equal((await get(null, f.q)).status, 401); assert.equal((await get(a, { from: 'x', to: 'y' })).status, 400);
  const link = (await send(a, 'dashboard')).replies.at(-1).link.token, dash = h => fetch(url + '/api/dashboard/report?' + new URLSearchParams({ from: f.q.from, to: f.q.to }), { headers: h }); const d = await dash({ authorization: 'Bearer ' + link }); assert.equal(d.status, 200); assert.match(d.headers.get('content-disposition'), /Hisaab-/); assert.equal((await dash({ cookie: a.cookie })).status, 401);
  const other = await get(b, f.q); assert.equal(other.status, 200); assert.ok(other.bytes.length < mine.bytes.length); // b sees only an empty report of their own
});

test('the same email opens the same chat, and a number alone never does', async () => {
  const a = await user('9111111111', { email: 'Ravi@Example.com ' }); await send(a, 'create a Food budget of 5000'); await send(a, 'lunch 200 upi'); const left = async h => text(await send(h, 'food budget'));
  assert.match(await left(await user('9111111111', { email: 'ravi@example.com' })), /₹4,800 left/); assert.match(await left(await user('9111111112', { email: 'ravi@example.com' })), /₹4,800 left/); assert.ok((await call('GET', '/api/me', null, a)).email === true);
  const n = mails.length, other = await step('9111111111', { email: 'thief@example.com' }); assert.equal(other.status, 409); assert.equal(mails.length, n); assert.doesNotMatch(await left(await user('9111111113')), /4,800/);
  assert.equal((await call('DELETE', '/api/me', {}, a)).status, 200); assert.doesNotMatch(await left(await user('9111111111', { email: 'ravi@example.com' })), /4,800/);
});
test('an older account with no email can add one, and is not opened by its number', async () => {
  const p = '9555555555', a = await user(p); await send(a, 'coffee 70 upi'); await db.query("update users set meta = meta #- '{user,email}' where phone = $1", [p]); await db.query("delete from owners where key = $1", ['email:' + p + '@example.com']); await db.query('update owners set sure = false where key = $1', [p]);
  assert.equal((await call('GET', '/api/me', null, a)).email, false); await user('9555555556', { email: 'taken@example.com' }); assert.equal((await call('POST', '/api/email', { email: 'taken@example.com' }, a)).status, 409); assert.equal((await call('POST', '/api/email', { email: 'x@example.com' })).status, 401);
  assert.equal((await call('POST', '/api/email', { email: 'kept@example.com' }, a)).next, 'otp'); assert.equal((await call('POST', '/api/email', { email: 'kept@example.com', otp: codeFor('kept@example.com') }, a)).status, 200); assert.equal((await call('GET', '/api/me', null, a)).email, true); assert.match(text(await send(await user(p, { email: 'kept@example.com' }), 'summary this month')), /₹70/);
  const q = '9555555557', old = await user(q); await send(old, 'coffee 90 upi'); await db.query("delete from owners where key = $1", ['email:' + q + '@example.com']); await db.query('update owners set sure = false where key = $1', [q]); assert.match(text(await send(await user(q, { email: 'new@example.com' }), 'summary this month')), /No spending/);
});
test('the name from sign-in is used on invites, and family still reaches someone who signs in again', async () => {
  const p = '9333333333', press = (h, r, title) => send(h, { type: 'action', action: r.replies.flatMap(z => z.buttons || []).find(z => z.title === title).id }), notes = async h => (await call('GET', '/api/updates?after=0', null, h)).notes;
  const me = await user('9444444444', { name: 'Rahul' }), r = await send(me, 'add my brother ' + p + '@example.com'); assert.ok(r.replies.at(-1).join); const bro = await user(p); const inv = (await notes(bro))[0]; assert.match(inv.replies[0].text, /\*Rahul\*[\s\S]*wants to connect with you/); await press(bro, inv, 'Accept');
  const again = await user(p); await send(me, 'rent 10000 upi'); await press(me, await send(me, 'split 10000 rent with brother'), 'Yes, send'); assert.match((await notes(again)).at(-1).replies[0].text, /shared an expense with you: rent/);
});
test('the email goes to Resend in the right shape, and one address cannot sign in endlessly', async () => {
  let got; const m = mailer({ key: 'k', from: 'Hisaab <hisaab@example.com>' }, async (u, o) => { got = { u, ...o, body: JSON.parse(o.body) }; return new Response('{}'); }); await m('a@example.com', '012345'); assert.equal(got.u, 'https://api.resend.com/emails'); assert.equal(got.headers.authorization, 'Bearer k'); assert.deepEqual(got.body.to, ['a@example.com']); assert.match(got.body.text, /012345/); assert.match(got.body.html, /012345/);
  await assert.rejects(mailer({ key: 'k', from: 'x' }, async () => new Response('{"name":"validation_error","message":"The x.com domain is not verified, ask me@x.com"}', { status: 403 }))('a@example.com', '1'), e => /403 validation_error: The x.com domain is not verified, ask \(email\)/.test(e.message) && !e.address); assert.equal(mailer({ key: '', from: 'x' }), undefined);
  const s2 = await listen(createHandler({ service: { signIn: async () => ({ next: 'otp' }) }, perAddress: 3 }), 0), out = []; for (let i = 0; i < 5; i++) out.push((await fetch('http://127.0.0.1:' + s2.address().port + '/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status); assert.deepEqual(out, [200, 200, 200, 429, 429]); s2.close(); s2.closeAllConnections();
});

test('times are saved correctly where the server clock is not Indian, also after a slow AI answer', async () => {
  const id = randomUUID(), s = createService({ store: pgStore(db), ai: { text: async () => { await new Promise(r => setTimeout(r, 30)); return { intent: 'expense', items: [{ item: 'petrol', amount: 300, cat: 'Transport' }] }; } }, shift: 5.5 * 3600e3 });
  await s.open(id, { phone: '9666666666', name: 'A', email: 'shift@example.com' }); await s.message(id, { id: 'shift-0001', type: 'text', text: 'coffee 20 upi' }); await s.message(id, { id: 'shift-0002', type: 'text', text: 'gaadi me tel dalwaya aaj' });
  const rows = await db.query('select item, at from entries where user_id = $1', [id]); assert.equal(rows.length, 2, JSON.stringify(rows)); for (const r of rows) assert.ok(Math.abs(new Date(r.at) - Date.now()) < 60e3, r.item + ' ' + r.at);
});

test('a Gmail account can send the code', async () => {
  const mails = {}, seen = [], srv = fakeGmail({ user: 'app@gmail.com', password: 'abcdefghijklmnop', mails, seen }); await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); let open = 0;
  const connect = async () => { const s = net.connect(srv.address().port, '127.0.0.1'); s.on('error', () => {}); await new Promise(ok => s.once('connect', ok)); open++; return { ...Duplex.toWeb(s), close: () => { open--; s.destroy(); } }; };
  const g = gmail({ user: ' app@gmail.com ', password: 'abcd efgh ijkl mnop', connect }); await g('ravi@example.com', '012345'); assert.equal(mails['ravi@example.com'], '012345');
  const parts = seen[0].split(/base64\r\n\r\n/).slice(1).map(x => Buffer.from(x.split('--hisaab')[0], 'base64').toString()); assert.match(parts[0], /code is 012345/); assert.match(parts[1], /<p[^>]*>012345<\/p>/); assert.match(seen[0], /^From: Hisaab <app@gmail.com>\r\nTo: <ravi@example.com>\r\n/); assert.ok(seen[0].split('\r\n').every(l => l.length < 200));
  await assert.rejects(g('bounce@example.com', '1'), e => e.address === true); await assert.rejects(gmail({ user: 'app@gmail.com', password: 'wrong', connect })('a@example.com', '1'), e => /app password: 535.*\(email\)/.test(e.message) && !e.address && !/me@example/.test(e.message)); assert.equal(open, 0); assert.equal(gmail({ user: 'a@gmail.com', password: '' }), undefined); srv.close();
});

test('Brevo sends as the confirmed sender', async () => {
  const calls = []; let senders = [{ name: 'Old', email: 'old@example.com', active: false }, { name: 'Me', email: 'me@example.com', active: true }, { name: 'Hisaab', email: 'app@example.com', active: true }], fail;
  const f = async (u, o) => { calls.push({ u, ...o, body: o.body && JSON.parse(o.body) }); if (u.endsWith('/senders')) return Response.json({ senders }); return fail ? Response.json(fail.body, { status: fail.status }) : Response.json({ messageId: '1' }, { status: 201 }); };
  const send = brevo({ key: ' k ' }, f); await send('a@example.com', '012345'); await send('b@example.com', '999999');
  assert.deepEqual(calls.map(c => c.u.replace('https://api.brevo.com/v3', '')), ['/senders', '/smtp/email', '/smtp/email']); assert.equal(calls[1].headers['api-key'], 'k');
  assert.deepEqual(calls[1].body.sender, { name: 'Hisaab', email: 'app@example.com' }); assert.deepEqual(calls[1].body.to, [{ email: 'a@example.com' }]); assert.match(calls[1].body.textContent, /012345/); assert.match(calls[1].body.htmlContent, /012345/);
  fail = { status: 400, body: { code: 'invalid_parameter', message: 'email is not valid in to' } }; await assert.rejects(send('x', '1'), e => e.address === true);
  fail = { status: 401, body: { code: 'unauthorized', message: 'unknown IP, ask me@example.com' } }; await assert.rejects(send('a@example.com', '1'), e => !e.address && /401 unauthorized: unknown IP, ask \(email\)/.test(e.message));
  fail = undefined; calls.length = 0; await brevo({ key: 'k', from: ' set@example.com ' }, f)('a@example.com', '1'); assert.equal(calls.length, 1); assert.equal(calls[0].body.sender.email, 'set@example.com');
  senders = []; await assert.rejects(brevo({ key: 'k' }, f)('a@example.com', '1'), /no confirmed sender/); assert.equal(brevo({ key: '' }), undefined);
});

test('an invite link brings a split to a new account, even with another email', async () => {
  const press = (h, r, title) => send(h, { type: 'action', action: r.replies.flatMap(z => z.buttons || []).find(z => z.title === title).id }), notes = async h => (await call('GET', '/api/updates?after=0', null, h)).notes, me = await user('9700000001', { name: 'Rahul' });
  await send(me, 'dinner 800 upi'); await send(me, 'split dinner with priya.old@example.com'); const r = await send(me, 'yes'), code = r.replies.at(-1).join.code; const own = await call('POST', '/api/invite', { code }, me); assert.equal(own.status, 400); assert.match(own.error, /your own invite/);
  assert.equal((await call('POST', '/api/invite', { code })).status, 401); assert.equal((await call('POST', '/api/invite', { code: 'nope' }, me)).status, 400);
  const v = await user('9700000002', { name: 'Priya', email: 'priya.new@example.com' }); assert.equal((await notes(v)).length, 0); assert.equal((await call('POST', '/api/invite', { code }, v)).status, 200); const [n] = await notes(v); assert.match(n.replies[0].text, /wants to split a bill with you: dinner/);
  assert.match(text(await press(v, n, 'Accept')), /now connected/); assert.match((await notes(me)).at(-1).replies[0].text, /\*Priya\* accepted[\s\S]*₹400/); assert.match((await notes(v)).at(-1).replies[0].text, /shared an expense with you: dinner/); assert.match(text(await send(v, 'summary this month')), /₹400/); assert.match(text(await send(me, 'summary this month')), /₹400/);
  await send(me, 'split taxi 200 with priya.new@example.com'); await send(me, 'yes'); assert.match((await notes(v)).at(-1).replies[0].text, /taxi/); // the email they joined with is known now
  const w = await user('9700000003', { name: 'Old', email: 'priya.old@example.com' }), [late] = await notes(w); await press(w, late, 'Accept'); assert.doesNotMatch(text(await send(w, 'connected')), /Rahul/); assert.equal((await db.query("select count(*)::int as n from users where jsonb_array_length(coalesce(meta->'outbox', '[]')) > 0"))[0].n, 0);
});

test('a family member and what was spent on them are kept', async () => {
  const u = await user('9700000009'); assert.match(text(await send(u, "i paid 10k vihaan's school fees")), /\*Vihaan\* is added to your family/); assert.match(text(await send(u, 'vihaan')), /Total spent: \*₹10,000\*[\s\S]*school fees/); assert.match(text(await send(u, 'show my family')), /\*Vihaan\*: ₹10,000 in total/); assert.match(text(await send(u, 'show all my expenses')), /school fees \(for Vihaan\)/);
});
