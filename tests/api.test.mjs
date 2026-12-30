import { makePin, tryPin } from '../src/pin.js';
import { fonts } from '../src/report/fonts.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.TZ = 'Asia/Kolkata';
const { openDb, migrate } = await import('../src/db.js');
const { pgStore } = await import('../src/store.js');
const { createService } = await import('../src/service.js');
const { createHandler, listen } = await import('../src/server.js');

let db, server, url, n = 0, time = null, delay = 0, answer = {};
const wait = async () => { if (delay) await new Promise(r => setTimeout(r, delay)); if (answer.error) throw answer.error; return answer; };
const ai = { text: wait, bill: wait, voice: wait };
before(async () => {
  db = await openDb({ databaseUrl: process.env.TEST_DATABASE_URL, dataDir: 'memory://' }); await migrate(db); await migrate(db); // TEST_DATABASE_URL must point to an empty test database
  const service = createService({ store: pgStore(db), ai, fonts, aiDailyLimit: 4, clock: () => time || new Date() });
  server = await listen(createHandler({ service, accessCode: 'team-code-1' }), 0); url = 'http://127.0.0.1:' + server.address().port;
});
after(async () => { server.close(); server.closeAllConnections(); await db.close(); });
const call = async (method, path, body, headers = {}) => { const r = await fetch(url + path, { method, headers: { ...(body && { 'content-type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], raw: r.headers.get('set-cookie'), ...(await r.json().catch(() => ({}))) }; };
let numbers = 0; const PIN = '7391', login = (phone, pin) => call('POST', '/api/session', { phone, code: 'team-code-1', ...(pin && { pin }) });
const user = async (phone = String(8000000000 + numbers++), pin = PIN) => { const r = await login(phone, pin); assert.equal(r.status, 200, JSON.stringify(r)); return { cookie: r.cookie }; };
const send = (h, m, id = 'message-' + n++) => call('POST', '/api/message', { id, ...(typeof m === 'string' ? { type: 'text', text: m } : m) }, h);
const text = r => r.replies.map(x => x.text).join('\n');

test('access code and test number are required', async () => {
  assert.equal((await call('POST', '/api/session', { phone: '9000000000', code: 'x' })).status, 403); assert.equal((await call('POST', '/api/session', { phone: '12', code: 'team-code-1' })).status, 400);
  assert.equal((await call('GET', '/api/me')).signedIn, false); assert.equal((await send({}, 'coffee 10')).status, 401); assert.match((await login('9000000000', PIN)).raw, /HttpOnly; SameSite=Strict/);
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
  const m = await user('9812345678'); await send(m, 'add my brother 9856476548 in this chat'); await press(m, await send(m, 'Rahul'), 'Send invite'); const v = await user('9856476548'); let got = await notes(v); assert.match(got[0].replies[0].text, /wants to add you/); await press(v, got[0], 'Accept'); assert.match((await notes(m))[0].replies[0].text, /accepted/);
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

test('one number opens one account, and only with its PIN', async () => {
  const p = '9111111111'; assert.equal((await login(p)).next, 'new'); assert.equal((await login(p, '12')).status, 400); assert.equal((await login(p, '1111')).status, 400);
  const a = await user(p, '7391'); await send(a, 'create a Food budget of 5000'); await send(a, 'lunch 200 upi'); assert.equal((await login(p)).next, 'pin');
  const b = await user(p, '7391'); assert.match(text(await send(b, 'food budget')), /₹4,800 left/); assert.notEqual(a.cookie, b.cookie); assert.equal((await call('GET', '/api/me', null, b)).pin, true); assert.ok((await call('GET', '/api/me', null, b)).history.length >= 3);
  assert.equal((await call('POST', '/api/pin', { pin: '8642' }, b)).status, 200); assert.equal((await login(p, '7391')).status, 403); assert.equal((await login(p, '8642')).status, 200); assert.equal((await call('POST', '/api/pin', { pin: '8642' })).status, 401);
});
test('guessing a PIN is stopped', async () => {
  const p = '9222222222'; await user(p, '7391'); const tries = []; for (let i = 0; i < 6; i++) tries.push((await login(p, '500' + i)).status); assert.deepEqual(tries, [403, 403, 403, 403, 429, 429]); assert.equal((await login(p, '7391')).status, 429); // even the right PIN waits
  const rec = makePin('7391'), t = 1e12; for (let i = 0; i < 5; i++) tryPin(rec, '0000', t); assert.equal(tryPin(rec, '7391', t + 14 * 60e3).state, 'locked'); for (let i = 0; i < 5; i++) tryPin(rec, '0000', t + 16 * 60e3); assert.equal(tryPin(rec, '7391', t + 60 * 60e3).state, 'locked'); assert.equal(tryPin(rec, '7391', t + 80 * 60e3).state, 'ok');
});
test('an account from before PINs keeps its data when it sets one, and family still reaches it', async () => {
  const p = '9333333333', a = await user(p); await send(a, 'coffee 70 upi'); await db.query('delete from logins where phone = $1', [p]); assert.equal((await call('GET', '/api/me', null, a)).pin, false); const seen = await login(p); assert.equal(seen.next, 'new'); assert.equal(seen.used, true);
  assert.equal((await call('POST', '/api/pin', { pin: '8642' }, a)).status, 200); const again = await user(p, '8642'); assert.match(text(await send(again, 'summary this month')), /₹70/);
  const press = (h, r, title) => send(h, { type: 'action', action: r.replies.flatMap(z => z.buttons || []).find(z => z.title === title).id }), notes = async h => (await call('GET', '/api/updates?after=0', null, h)).notes;
  const me = await user('9444444444'); await send(me, 'add my brother ' + p); await press(me, await send(me, 'Rahul'), 'Send invite'); await press(again, (await notes(again))[0], 'Accept'); const third = await user(p, '8642'); await send(me, 'rent 10000 upi'); await press(me, await send(me, 'split 10000 rent with brother'), 'Yes, send'); assert.match((await notes(third)).at(-1).replies[0].text, /shared an expense with you: rent/);
  assert.equal((await call('DELETE', '/api/me', {}, a)).status, 200); assert.equal((await login(p)).next, 'new');
});
