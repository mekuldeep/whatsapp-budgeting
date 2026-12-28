import test from 'node:test';
import assert from 'node:assert/strict';
import { gemini } from '../src/ai/gemini.js';
import { newState } from '../src/core/engine.js';
const now = new Date(2026, 11, 28), s = newState('t', now), cfg = { geminiKey: 'test-only', geminiModel: 'm' };
const fake = (out, seen = {}) => async (u, o) => { Object.assign(seen, { u, o }); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: typeof out === 'string' ? out : JSON.stringify(out) }] } }] }) }; };
test('bill: sends the photo, keeps the key out of the address and checks the answer', async () => {
  const seen = {}, b = await gemini(cfg, fake({ intent: 'bill', shop: 'A', amount: 45 }, seen)).bill(s, 'image/jpeg', 'AAAA', now);
  assert.equal(b.amount, 45); assert.ok(!seen.u.includes('test-only')); assert.equal(JSON.parse(seen.o.body).contents[0].parts[1].inline_data.mime_type, 'image/jpeg');
});
test('voice returns what was heard', async () => assert.equal((await gemini(cfg, fake({ intent: 'unknown', heard: 'चाय 20' })).voice(s, 'audio/wav', 'AAAA', now)).heard, 'चाय 20'));
test('a broken answer becomes unknown', async () => assert.equal((await gemini(cfg, fake('not json')).text(s, 'x', now)).intent, 'unknown'));
test('usage limit is reported', async () => assert.rejects(gemini(cfg, async () => ({ ok: false, status: 429 })).text(s, 'x', now), e => e.code === 'ai_busy'));
