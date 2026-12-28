// Server only. Reads voice notes, bills and unclear text with Gemini and returns the same JSON intent the engine expects.
// The key comes from the GEMINI_API_KEY environment variable and must never reach the browser.
import { textPrompt, billPrompt, cleanIntent } from './engine.js';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const IMAGES = ['image/jpeg', 'image/png', 'image/webp'], MAX = 8e6; // base64 characters
const AUDIO = ['audio/ogg', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/webm', 'audio/aac', 'audio/mp4'];

async function ask(parts, fetcher = fetch) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const res = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
  });
  if (!res.ok) throw Object.assign(new Error('Gemini request failed: ' + res.status), { code: res.status === 429 ? 'rate_limited' : 'failed' });
  const out = (await res.json()).candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  try { return JSON.parse(out); } catch { return { intent: 'unknown' }; }
}
const media = (list, mime, data) => {
  mime = String(mime).split(';')[0];
  if (!list.includes(mime) || typeof data !== 'string' || data.length > MAX) throw Object.assign(new Error('Unsupported file'), { code: 'bad_file' });
  return { inline_data: { mime_type: mime, data } };
};
export const readText = async (state, text, now, f) => cleanIntent(await ask([{ text: textPrompt(state, text, now) }], f), now);
export const readBill = async (state, mime, data, now, f) => cleanIntent(await ask([{ text: billPrompt(state, now) }, media(IMAGES, mime, data)], f), now);
export const readVoice = async (state, mime, data, now, f) => cleanIntent(await ask([{ text: textPrompt(state, '(the attached voice note is the message)', now) }, media(AUDIO, mime, data)], f), now);
