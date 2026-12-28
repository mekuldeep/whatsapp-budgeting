// Google Gemini over its REST API. Server only: the key must never reach the browser.
import { textPrompt, billPrompt, voicePrompt, cleanIntent } from '../core/engine.js';

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const AUDIO_TYPES = ['audio/ogg', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/aac', 'audio/flac'];

export function gemini({ geminiKey, geminiModel }, fetcher = fetch) {
  async function ask(parts) {
    const res = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`, {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
    });
    if (!res.ok) throw Object.assign(new Error('Gemini request failed with status ' + res.status), { code: res.status === 429 ? 'ai_busy' : 'ai_failed' });
    const out = (await res.json()).candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    try { return JSON.parse(out); } catch { return { intent: 'unknown' }; }
  }
  const file = (mime_type, data) => ({ inline_data: { mime_type, data } });
  return {
    text: async (state, text, now) => cleanIntent(await ask([{ text: textPrompt(state, text, now) }]), now),
    bill: async (state, mime, data, now) => cleanIntent(await ask([{ text: billPrompt(state, now) }, file(mime, data)]), now),
    voice: async (state, mime, data, now) => cleanIntent(await ask([{ text: voicePrompt(state, now) }, file(mime, data)]), now),
  };
}
