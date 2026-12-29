// The one place that chooses an AI. Each job goes to the first provider that has a key:
//   text(state, text, now)          -> a checked intent, for messages our rules cannot read
//   bill(state, mime, base64, now)  -> a checked intent
//   voice(state, mime, base64, now) -> { heard } and, from Gemini, an intent as well
import { claude } from './claude.js';
import { cloudflareAI, CHAT, SPEECH } from './cloudflare.js';
import { gemini } from './gemini.js';
import { sarvam } from './sarvam.js';

export function createAI(c) {
  const cl = c.claudeKey ? claude(c) : null, ge = c.geminiKey ? gemini(c) : null, sa = c.sarvamKey ? sarvam(c) : null, cf = c.cloudflareAI ? cloudflareAI(c.cloudflareAI) : null;
  const main = cl || ge || cf, mainName = cl ? c.claudeModel : ge ? c.geminiModel : cf ? CHAT : 'off';
  return { text: main?.text, bill: main?.bill, voice: (sa || ge || cf)?.voice, uses: { bills: mainName, 'unclear messages': mainName, voice: sa ? 'Sarvam saaras:v4' : ge ? c.geminiModel : cf ? SPEECH : 'off' } };
}
