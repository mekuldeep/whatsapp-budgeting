// The one place that chooses an AI. Each job has an order; providers without a key are left out.
//   text(state, text, now)          -> a checked intent, for messages our rules cannot read
//   bill(state, mime, base64, now)  -> a checked intent
//   voice(state, mime, base64, now) -> { heard } and, from Gemini, an intent as well
// If one is slow or fails, the next one is asked. Only the provider, time and error are logged, never what the user sent.
import { claude } from './claude.js';
import { cloudflareAI, CHAT, SPEECH } from './cloudflare.js';
import { gemini } from './gemini.js';
import { sarvam } from './sarvam.js';

const WAIT = { text: 9000, bill: 18000, voice: 15000 }; // how long to wait before asking the next one
function inOrder(job, list, log) {
  if (!list.length) return undefined;
  return async (...args) => {
    let last;
    for (const [i, [name, run]] of list.entries()) {
      const from = Date.now(); let timer;
      try {
        const late = new Promise((_, no) => { if (i < list.length - 1) timer = setTimeout(() => no(Object.assign(new Error('too slow'), { code: 'ai_busy' })), WAIT[job]); });
        const r = await Promise.race([run(...args), late]); log(`AI ${job}: ${name} ${Date.now() - from} ms`); return r;
      } catch (e) { last = e; log(`AI ${job}: ${name} failed after ${Date.now() - from} ms: ${String(e.message).slice(0, 200)}`); } finally { clearTimeout(timer); }
    }
    throw last;
  };
}
export function createAI(c, log = console.log) {
  const cl = c.claudeKey && { n: c.claudeModel, ...claude(c) }, ge = c.geminiKey && { n: c.geminiModel, ...gemini(c) }, sa = c.sarvamKey && { n: 'Sarvam saaras:v4', ...sarvam(c) }, cf = c.cloudflareAI && { n: CHAT, ...cloudflareAI(c.cloudflareAI) };
  const jobs = { text: [cl, cf, ge], bill: [cl, ge, cf], voice: [sa, ge, cf] }, out = {}, first = {}; // Gemini's free plan is accurate but often slow, so it is second for messages
  for (const job in jobs) { const list = jobs[job].filter(Boolean).map(p => [p === cf && job === 'voice' ? SPEECH : p.n, p[job]]); out[job] = inOrder(job, list, log); first[job] = list.map(x => x[0]).join(', then ') || 'off'; }
  return { ...out, uses: { bills: first.bill, 'unclear messages': first.text, voice: first.voice } };
}
