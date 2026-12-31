// Runs the Cloudflare version in Cloudflare's local simulator and uses it like a person would: npm run test:cloudflare
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fakeGmail } from './fake-gmail.mjs';
const mails = {}, post = fakeGmail({ user: 'app@gmail.com', password: 'abcdefghijklmnop', mails }).listen(8792, '127.0.0.1'); // stands in for Gmail
const dir = await mkdtemp(tmpdir() + '/hisaab-'), port = 8791, url = `http://127.0.0.1:${port}`;
const p = spawn('npx', ['wrangler', 'dev', '--local', '--port', port, '--persist-to', dir, '--var', 'ANTHROPIC_API_KEY:not-a-key', '--var', 'SARVAM_API_KEY:not-a-key', '--var', 'GMAIL_USER:app@gmail.com', '--var', 'GMAIL_APP_PASSWORD:abcd efgh ijkl mnop', '--var', 'SMTP_TEST_PORT:8792', '--show-interactive-dev-session=false'], { detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false' } });
let log = ''; p.stdout.on('data', d => (log += d)); p.stderr.on('data', d => (log += d));
const call = async (method, path, body, headers = {}) => { const r = await fetch(url + path, { method, headers: { ...(body && { 'content-type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) }); return { status: r.status, set: r.headers.get('set-cookie'), headers: r.headers, ...(await r.json().catch(() => ({}))) }; };
let n = 0; const send = (h, m, id = 'message-' + n++) => call('POST', '/api/message', { id, ...(typeof m === 'string' ? { type: 'text', text: m } : m) }, h);
const text = r => { assert.equal(r.status, 200, JSON.stringify(r)); return r.replies.map(x => x.text).join('\n'); };
let numbers = 0; const user = async (phone = String(8000000000 + numbers++), more) => { const who = { name: 'Rahul', phone, email: phone + '@example.com', ...more }; let give = who, a = await call('POST', '/api/session', give); if (a.status === 409) { give = { email: who.email }; a = await call('POST', '/api/session', give); } assert.equal(a.next, 'otp', JSON.stringify(a)); const r = await call('POST', '/api/session', { ...give, otp: mails[who.email.toLowerCase()] }); assert.equal(r.status, 200, JSON.stringify(r)); assert.match(r.set, /HttpOnly; SameSite=Strict.*Secure/); return { cookie: r.set.split(';')[0] }; };
try {
  for (let i = 0; ; i++) { try { if ((await fetch(url + '/api/health')).ok) break; } catch { /* starting */ } if (i > 120) throw new Error('The simulator did not start.\n' + log); await new Promise(r => setTimeout(r, 500)); }
  for (const f of ['/', '/dashboard', '/app.js', '/engine.js', '/family.js', '/report.js', '/styles.css']) { const r = await fetch(url + f); assert.equal(r.status, 200, f); assert.match(r.headers.get('content-security-policy') || '', /default-src 'none'/, f); }
  for (const f of ['/.env', '/src/config.js', '/wrangler.jsonc', '/_headers']) assert.equal((await fetch(url + f)).status, 404, f);
  const who0 = { name: 'A', phone: '9000000000', email: 'a0@example.com' }; assert.deepEqual([(await call('POST', '/api/session', who0)).next, (await call('POST', '/api/session', { ...who0, otp: 'nope' })).status, (await call('POST', '/api/session', { ...who0, email: '' })).status], ['otp', 403, 400]); assert.equal((await call('POST', '/api/session', { email: 'nobody@example.com' })).status, 404);
  const a = await user(), b = await user();
  assert.match(text(await send(a, 'Create a Coffee budget of 1000')), /Welcome[\s\S]*Budget created/); assert.match(text(await send(a, 'coffee 120.50')), /₹879.50 left/); assert.match(text(await send(b, 'summary this month')), /No spending/);
  const x = await send(a, 'coffee 100', 'same-id-0001'), y = await send(a, 'coffee 100', 'same-id-0001'); assert.deepEqual(x.replies, y.replies);
  await Promise.all([1, 2, 3, 4, 5, 6].map(i => send(a, 'coffee ' + i))); assert.match(text(await send(a, 'coffee budget')), /₹758.50/); // 1000 - 120.5 - 100 - 21
  await send(a, 'reset coffee budget'); await send(a, 'yes'); assert.match(text(await send(a, 'coffee budget')), /₹1,000/); await send(a, 'undo'); assert.match(text(await send(a, 'coffee budget')), /₹758.50/);
  const r = await send(a, 'dashboard'), t = r.replies[0].link.token, h = { authorization: 'Bearer ' + t }, d = await call('GET', '/api/dashboard', null, h);
  assert.equal(d.entries.length, 8); const mins = (Date.parse(d.expires) - Date.now()) / 60e3; assert.ok(mins > 13 && mins < 15.1, 'link minutes ' + mins);
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); assert.ok(d.entries.every(e => e.day === today), 'Indian date'); assert.ok(d.entries.every(e => Math.abs(Date.parse(e.at) - Date.now()) < 120e3), 'saved time');
  const e = await call('POST', '/api/dashboard', { op: 'saveEntry', data: { id: d.entries[0].id, item: 'Latte', amount: 20.5, cat: 'Coffee', day: today } }, h); assert.equal(e.result, 'ok'); assert.match(text(await send(a, 'coffee budget')), /₹858.50/);
  assert.equal((await call('GET', '/api/dashboard', null, { authorization: 'Bearer ' + t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A') })).status, 401); assert.equal((await call('GET', '/api/dashboard', null, { authorization: 'Bearer ' + 'a'.repeat(64) + '_x' })).status, 401);
  assert.equal((await call('GET', '/api/me', null, { cookie: 'hisaab=' + t })).signedIn, false); assert.ok(!JSON.stringify((await call('GET', '/api/me', null, a)).history).includes(t));
  // the same email opens the same chat, and its number is refused for another email
  const c1 = await user('9111111111', { email: 'ravi@example.com' }); await send(c1, 'coffee 70 upi'); for (const c2 of [await user('9111111119', { email: 'RAVI@example.com' })]) assert.match(text(await send(c2, 'summary this month')), /₹70/); assert.equal((await call('POST', '/api/session', { name: 'B', phone: '9111111111', email: 'b@example.com' })).status, 409);
  // a PDF report, with Hindi, made inside the simulator
  await send(a, 'दूध 45 upi'); const pdf = (await send(a, 'send my report')).replies.at(-1).file, file = async h => { const z = await fetch(url + '/api/report?' + new URLSearchParams(Object.entries(pdf.q).filter(v => v[1])), { headers: h }); return { status: z.status, type: z.headers.get('content-type'), start: Buffer.from(await z.arrayBuffer()).subarray(0, 5).toString() }; };
  assert.deepEqual(await file(a), { status: 200, type: 'application/pdf', start: '%PDF-' }); assert.equal((await file({})).status, 401);
  // family: an invite waits for a number with no account, then two people share an expense
  const press = async (h, r, title) => { const x = r.replies.flatMap(z => z.buttons || []).find(z => z.title === title); assert.ok(x, title + ' in ' + JSON.stringify(r)); return send(h, { type: 'action', action: x.id }); }, notes = async (h, after = 0) => { const z = await call('GET', '/api/updates?after=' + after, null, h); assert.equal(z.status, 200); return z.notes; };
  const m = await user('9812345678'); await press(m, await send(m, 'add my brother 9856476548 in this chat'), 'Send invite');
  const v = await user('9856476548'); let got = await notes(v); assert.match(got[0].replies[0].text, /Rahul[\s\S]*wants to add you/); await press(v, got[0], 'Accept'); assert.match((await notes(m))[0].replies[0].text, /accepted/);
  await send(m, 'electricity bill 5000 upi'); assert.match(text(await press(m, await send(m, 'send 50 percent to bhai, message: pay by Friday'), 'Yes, send')), /owes you ₹2,500/);
  got = await notes(v, got[0].seq); assert.equal(got.length, 1); assert.match(got[0].replies[0].text, /Rahul[\s\S]*electricity bill[\s\S]*₹2,500[\s\S]*pay by Friday/); assert.match(text(await send(v, 'summary this month')), /₹2,500/); assert.ok((await call('GET', '/api/me', null, v)).history.some(z => z.body.type === 'note'));
  await press(v, got[0], 'Not mine'); assert.match(text(await send(m, 'summary this month')), /₹5,000/); assert.equal((await call('DELETE', '/api/me', {}, v)).status, 200); assert.match((await notes(m)).at(-1).replies[0].text, /Brother/); assert.equal((await call('GET', '/api/updates?after=0')).status, 401);
  assert.match(text(await send(a, { type: 'image', mime: 'image/jpeg', data: 'A'.repeat(3e6) })), /nothing was saved/); assert.match(text(await send(a, { type: 'audio', mime: 'audio/wav', data: 'AAAA' })), /nothing was saved/); // the keys are fake
  assert.equal((await call('DELETE', '/api/me', {}, a)).status, 200); assert.equal((await call('GET', '/api/me', null, a)).signedIn, false); assert.equal((await call('GET', '/api/me', null, b)).signedIn, true);
  let last; for (let i = 0; i < 24; i++) last = await call('POST', '/api/session', { ...who0, otp: '111111' }); assert.equal(last.status, 429);
  console.log('Cloudflare checks passed');
} catch (e) { console.error(e, log.slice(-3000)); process.exitCode = 1; } finally { post.close(); try { process.kill(-p.pid, 'SIGKILL'); } catch { /* already stopped */ } await rm(dir, { recursive: true, force: true }).catch(() => {}); }
