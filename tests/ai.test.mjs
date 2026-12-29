import test from 'node:test';
import assert from 'node:assert/strict';
import { claude } from '../src/ai/claude.js';
import { sarvam } from '../src/ai/sarvam.js';
import { createAI } from '../src/ai/index.js';
import { newState } from '../src/core/engine.js';
const now = new Date(2026, 11, 29), s = newState('t', now); s.budgets.push({ id: 'b1', name: 'Coffee' });
const cfg = { claudeKey: 'secret-c', claudeModel: 'claude-haiku-5-5', sarvamKey: 'secret-s' };
const reply = (o, status = 200, seen = {}) => async (u, q) => { Object.assign(seen, { u: String(u.url || u), q }); return new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } }); };
const said = (o, stop = 'end_turn') => ({ stop_reason: stop, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(o) }] });
test('Claude: request format, thinking skipped, answer checked', async () => {
  const seen = {}, r = await claude(cfg, reply(said({ intent: 'bill', shop: 'Cafe', amount: 472.5, day: '2026-12-28', cat: 'Food', unclear: false }), 200, seen)).bill(s, 'image/jpeg', 'AAAA', now), b = JSON.parse(seen.q.body);
  assert.equal(r.amount, 472.5); assert.equal(b.model, 'claude-haiku-5-5'); assert.equal(b.messages[0].content[0].source.media_type, 'image/jpeg'); assert.equal(b.output_config.format.type, 'json_schema'); assert.equal(b.temperature, undefined); assert.equal(seen.q.headers['x-api-key'], 'secret-c'); assert.ok(!seen.u.includes('secret'));
});
test('Claude: a cut-off answer, limits and errors save nothing', async () => {
  await assert.rejects(claude(cfg, reply(said({}, 'max_tokens'))).text(s, 'x', now), e => e.code === 'ai_failed');
  await assert.rejects(claude(cfg, reply({}, 529)).text(s, 'x', now), e => e.code === 'ai_busy');
  await assert.rejects(claude(cfg, reply({ error: { message: 'bad key' } }, 401)).text(s, 'x', now), e => e.code === 'ai_failed' && !e.message.includes('secret'));
});
test('Sarvam: sends the recording and budget names, returns the words', async () => {
  const seen = {}, r = await sarvam(cfg, reply({ transcript: ' चाय पर 50 रुपये ', language_code: 'hi-IN' }, 200, seen)).voice(s, 'audio/wav', 'AAAA');
  assert.deepEqual(r, { heard: 'चाय पर 50 रुपये', heardOnly: true }); assert.ok(seen.u.endsWith('/speech-to-text'));
  const f = seen.q.body instanceof FormData ? seen.q.body : await new Response(seen.q.body, { headers: seen.q.headers }).formData(); assert.equal(f.get('model'), 'saaras:v4'); assert.equal(f.get('mode'), 'codemix'); assert.ok(f.get('file').size > 0);
});
test('Sarvam: errors never carry the key', async () => assert.rejects(sarvam(cfg, reply({ error: { message: 'no' } }, 403)).voice(s, 'audio/wav', 'AAAA'), e => e.code === 'ai_failed' && !JSON.stringify(e, Object.getOwnPropertyNames(e)).includes('secret')));
test('each job goes to the right provider', () => {
  assert.equal(createAI({}).voice, undefined); const a = createAI({ ...cfg, geminiKey: 'g', geminiModel: 'gem' }); assert.match(a.uses.voice, /Sarvam/); assert.equal(a.uses.bills, 'claude-haiku-5-5');
  const b = createAI({ sarvamKey: 'x' }); assert.ok(b.voice); assert.equal(b.bill, undefined);
});
