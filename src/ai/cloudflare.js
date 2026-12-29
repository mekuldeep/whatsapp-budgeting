// Cloudflare's own AI, used only when a job has no provider with a key. It needs no key and has a free daily allowance.
import { textPrompt, billPrompt, cleanIntent } from '../core/engine.js';
import { TEXT, BILL } from './claude.js';

export const CHAT = '@cf/google/gemma-4-26b-a4b-it', SPEECH = '@cf/openai/whisper-large-v3-turbo';
export function cloudflareAI(binding) {
  async function run(model, input) {
    let timer;
    try {
      return await Promise.race([binding.run(model, input), new Promise((_, no) => { timer = setTimeout(() => no(new Error('took too long')), 30000); })]);
    } catch (e) { throw Object.assign(new Error('Cloudflare AI failed: ' + String(e.message).slice(0, 200)), { code: /neurons|allocation|capacity|429|3040/i.test(e.message) ? 'ai_busy' : 'ai_failed' }); } finally { clearTimeout(timer); }
  }
  async function ask(content, name, schema) {
    const r = await run(CHAT, { messages: [{ role: 'user', content }], max_tokens: 1500, temperature: 0, chat_template_kwargs: { enable_thinking: false }, response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } } });
    const c = r.choices?.[0], out = c?.message?.content;
    if (!out || c.finish_reason === 'length') throw Object.assign(new Error('Cloudflare AI gave no complete answer'), { code: 'ai_failed' });
    try { return JSON.parse(out); } catch { return { intent: 'unknown' }; }
  }
  const hear = async (audio, state, language) => String((await run(SPEECH, { audio, vad_filter: true, condition_on_previous_text: false, ...(language && { language }), initial_prompt: ['chai 20 rupaye', 'Food budget 5000', ...state.budgets.map(b => b.name).slice(0, 20)].join(', ') })).text || '').trim();
  return {
    text: async (state, text, now) => cleanIntent(await ask(textPrompt(state, text, now), 'message', TEXT), now),
    // In testing this model gave a made-up total for a damaged picture, so its totals are always confirmed by the user.
    bill: async (state, mime, data, now) => { const b = cleanIntent(await ask([{ type: 'text', text: billPrompt(state, now) }, { type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } }], 'bill', BILL), now); return b.intent === 'bill' ? { ...b, unclear: true } : b; },
    async voice(state, mime, data) {
      let heard = await hear(data, state);
      if (/[\u0600-\u06FF]/.test(heard)) heard = await hear(data, state, 'hi'); // spoken Hindi sometimes comes back in Urdu letters
      return { heard: heard.slice(0, 500), heardOnly: true };
    },
  };
}
