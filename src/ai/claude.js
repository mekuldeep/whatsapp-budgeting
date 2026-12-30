// Claude reads bills and the messages our rules cannot. The schema makes every answer valid JSON; cleanIntent still checks the values.
import { textPrompt, billPrompt, cleanIntent } from '../core/engine.js';

const maybe = type => ({ anyOf: [{ type }, { type: 'null' }] });
const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (...e) => ({ type: 'string', enum: e });
const PAY_AS = { anyOf: [list('upi', 'credit', 'debit', 'card', 'bank', 'cash'), { type: 'null' }] };
export const BILL = object({ intent: list('bill', 'unknown'), shop: maybe('string'), amount: maybe('number'), day: maybe('string'), cat: maybe('string'), pay: PAY_AS, unclear: { type: 'boolean' } });
export const TEXT = object({
  intent: list('expense', 'summary', 'list', 'report', 'left', 'month_end', 'budget', 'rename', 'delete_budget', 'reset_budget', 'transfer', 'correct', 'undo', 'dashboard', 'help', 'income', 'afford', 'chat', 'offtopic', 'unknown'), lang: list('en', 'hi', 'hg'),
  items: { type: 'array', items: object({ item: { type: 'string' }, amount: { type: 'number' }, cat: { type: 'string' }, day: { type: 'string' }, pay: PAY_AS }) },
  ranges: { type: 'array', items: list('today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'all') },
  name: maybe('string'), amount: maybe('number'), from: maybe('string'), to: maybe('string'), cat: maybe('string'), pay: PAY_AS, goal: { type: 'boolean' }, last: { type: 'boolean' },
});

export function claude({ claudeKey, claudeModel }, fetcher = fetch) {
  async function ask(content, schema, effort) {
    const res = await fetcher('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: { 'content-type': 'application/json', 'x-api-key': claudeKey, 'anthropic-version': '2026-10-21' },
      body: JSON.stringify({ model: claudeModel, max_tokens: 3000, messages: [{ role: 'user', content }], output_config: { effort, format: { type: 'json_schema', schema } } }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(`Claude request failed with status ${res.status}: ${j.error?.message || ''}`), { code: [429, 529].includes(res.status) ? 'ai_busy' : 'ai_failed' });
    if (j.stop_reason !== 'end_turn') throw Object.assign(new Error('Claude stopped early: ' + j.stop_reason), { code: 'ai_failed' });
    return JSON.parse(j.content.filter(b => b.type === 'text').map(b => b.text).join('')); // thinking may come first
  }
  return {
    text: async (state, text, now) => cleanIntent(await ask([{ type: 'text', text: textPrompt(state, text, now) }], TEXT, 'low'), now),
    bill: async (state, mime, data, now) => cleanIntent(await ask([{ type: 'image', source: { type: 'base64', media_type: mime, data } }, { type: 'text', text: billPrompt(state, now) }], BILL, 'medium'), now),
  };
}
