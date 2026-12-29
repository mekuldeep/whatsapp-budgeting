// Sarvam turns an Indian-language voice note into text. Understanding that text is left to our rules, then to ai.text.
import { SarvamAIClient } from 'sarvamai';
export const MAX_SECONDS = 30; // the limit of this endpoint

export function sarvam({ sarvamKey }, fetcher) {
  const client = new SarvamAIClient({ apiSubscriptionKey: sarvamKey, ...(fetcher && { fetch: fetcher }) });
  return {
    async voice(state, mime, data) {
      const type = mime.split('/')[1].replace('mpeg', 'mp3'), file = new File([Buffer.from(data, 'base64')], 'voice.' + type, { type: mime });
      try {
        const r = await client.speechToText.transcribe({ file, model: 'saaras:v4', mode: 'codemix', language_code: 'unknown', keyterms: state.budgets.map(b => b.name).slice(0, 50) }, { timeoutInSeconds: 25, maxRetries: 1 });
        return { heard: String(r.transcript || '').trim().slice(0, 500), heardOnly: true };
      } catch (e) { // the full error can hold the request and its key, so only its status is passed on
        throw Object.assign(new Error('Sarvam request failed with status ' + (e.statusCode || 'none')), { code: e.statusCode === 429 || e.statusCode === 503 ? 'ai_busy' : 'ai_failed' });
      }
    },
  };
}
