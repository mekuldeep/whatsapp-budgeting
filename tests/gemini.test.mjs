import test from 'node:test'; import assert from 'node:assert/strict';
import { readBill, readVoice, readText } from '../gemini.js'; import { newState } from '../engine.js';
const now = new Date(2026, 11, 28), s = newState('t', now);
const fake = (obj, seen) => async (u, o) => { seen.u = u; seen.o = o; return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] }) }; };
test('needs a key', async () => { delete process.env.GEMINI_API_KEY; await assert.rejects(readText(s, 'x', now), /not set/); });
test('sends media, keeps the key out of the address, checks the answer', async () => {
  process.env.GEMINI_API_KEY = 'test-only'; const seen = {};
  const b = await readBill(s, 'image/jpeg', 'AAAA', now, fake({ intent: 'bill', shop: 'A', amount: 45 }, seen)); assert.equal(b.amount, 45); assert.ok(!seen.u.includes('test-only')); assert.equal(JSON.parse(seen.o.body).contents[0].parts[1].inline_data.mime_type, 'image/jpeg');
  assert.equal((await readVoice(s, 'audio/ogg; codecs=opus', 'AAAA', now, fake('not json', seen))).intent, 'unknown'); await assert.rejects(readBill(s, 'text/html', 'x', now, fake({}, seen)), /Unsupported/);
  await assert.rejects(readText(s, 'x', now, async () => ({ ok: false, status: 429 })), e => e.code === 'rate_limited');
});
