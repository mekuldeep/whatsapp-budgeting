// Turns one voice recording (30 seconds or less) into text with Sarvam.
// Run: node scripts/sarvam-first-call.mjs path/to/recording.wav
import { createReadStream } from 'node:fs';
import { SarvamAIClient } from 'sarvamai';

process.loadEnvFile('.env');
const file = process.argv[2];
if (!file) throw new Error('Add the path of a recording.');
if (!process.env.SARVAM_API_KEY) throw new Error('SARVAM_API_KEY is missing from .env.');

const client = new SarvamAIClient({ apiSubscriptionKey: process.env.SARVAM_API_KEY });
try {
  const r = await client.speechToText.transcribe({ file: createReadStream(file), model: 'saaras:v4', mode: 'codemix', language_code: 'unknown' });
  console.log('Heard:   ', r.transcript);
  console.log('Language:', r.language_code);
} catch (e) { // never print the whole error: it can hold the request and its key
  console.error('Sarvam call failed:', e.statusCode || '', e.body?.error?.message || e.message);
  process.exitCode = 1;
}
