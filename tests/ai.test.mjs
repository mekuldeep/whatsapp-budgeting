import test from 'node:test';
import assert from 'node:assert/strict';
import { claude } from '../src/ai/claude.js';
import { sarvam } from '../src/ai/sarvam.js';
import { cloudflareAI } from '../src/ai/cloudflare.js';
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
  assert.equal(createAI({}).voice, undefined); const a = createAI({ ...cfg, geminiKey: 'g', geminiModel: 'gem' }); assert.match(a.uses.voice, /Sarvam/); assert.match(a.uses.bills, /^claude-haiku-5-5, then gem$/);
  const b = createAI({ sarvamKey: 'x' }); assert.ok(b.voice); assert.equal(b.bill, undefined);
});
test('Cloudflare AI: used only without keys, totals always confirmed, Urdu letters retried as Hindi', async () => {
  const asked = [], answers = [{ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ intent: 'bill', shop: 'Cafe', amount: 378, day: '2026-12-28', cat: 'Food', unclear: false }) } }] }, { text: 'چائے بیس' }, { text: 'चाय बीस' }];
  const c = cloudflareAI({ run: async (m, i) => { asked.push(i); return answers.shift(); } });
  const b = await c.bill(s, 'image/jpeg', 'AAAA', now); assert.equal(b.amount, 378); assert.equal(b.unclear, true); assert.match(asked[0].messages[0].content[1].image_url.url, /^data:image\/jpeg;base64,AAAA$/);
  assert.deepEqual(await c.voice(s, 'audio/wav', 'AAAA'), { heard: 'चाय बीस', heardOnly: true }); assert.equal(asked[2].language, 'hi');
  await assert.rejects(cloudflareAI({ run: async () => { throw new Error('you have used up your daily free allocation of 10,000 neurons'); } }).text(s, 'x', now), e => e.code === 'ai_busy');
  const both = createAI({ ...cfg, cloudflareAI: {} }); assert.match(both.uses.bills, /^claude-haiku-5-5/); assert.match(both.uses.voice, /Sarvam/); assert.match(createAI({ cloudflareAI: {} }).uses.voice, /whisper/);
});
test('a failed AI is replaced by the next one, and the log never holds the message', async () => {
  const lines = [], run = async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ intent: 'offtopic', lang: 'en' }) } }] }), real = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 429 });
  try {
    const a = createAI({ claudeKey: 'k', claudeModel: 'm', geminiKey: 'g', geminiModel: 'gem', cloudflareAI: { run } }, l => lines.push(l));
    assert.equal((await a.text(s, 'private words', now)).intent, 'offtopic'); assert.equal(lines.length, 2); assert.match(lines[0], /^AI text: m failed/); assert.ok(!lines.join().includes('private'));
    await assert.rejects(createAI({ geminiKey: 'g', geminiModel: 'gem' }, () => {}).text(s, 'x', now), e => e.code === 'ai_busy');
  } finally { globalThis.fetch = real; }
});
