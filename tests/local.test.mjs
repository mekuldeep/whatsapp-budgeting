import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('on your own computer the code is always 123456', async () => {
  const port = '8191', none = Object.fromEntries(['BREVO_API_KEY', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'RESEND_API_KEY', 'MAIL_FROM', 'DATABASE_URL', 'NODE_ENV'].map(k => [k, ''])), p = spawn('node', ['src/start.js'], { env: { ...process.env, ...none, PORT: port, DATA_DIR: join(mkdtempSync(join(tmpdir(), 'hisaab-')), 'db') } }); let out = ''; p.stdout.on('data', d => (out += d));
  try {
    for (let i = 0; i < 150 && !/Sign-in code/.test(out); i++) await new Promise(r => setTimeout(r, 200)); assert.match(out, /always 123456/);
    const call = async b => { const r = await fetch(`http://127.0.0.1:${port}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; }, who = { name: 'A', phone: '9000000000', email: 'a@example.com' };
    assert.deepEqual(await call(who), { status: 200, next: 'otp', test: '123456' }); assert.equal((await call({ ...who, otp: '111111' })).status, 403); assert.equal((await call({ ...who, otp: '123456' })).status, 200);
    for (let i = 0; i < 8; i++) assert.equal((await call({ email: who.email })).next, 'otp'); assert.equal((await call({ email: who.email, otp: '123456' })).status, 200); // no waiting and no hourly limit
  } finally { p.kill(); }
});
test('the live version never uses the fixed code', () => { assert.doesNotMatch(readFileSync('src/cloudflare/worker.js', 'utf8'), /local\.js|localCodes/); });
