// Shows what the AI reads from your own samples, using the keys in .env.
// Run: npm run check:ai -- bill1.jpg voice1.wav "bhai kal momos wale ko 80 diye the"
import { config } from '../src/config.js';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createAI } from '../src/ai/index.js';
import { newState } from '../src/core/engine.js';

const TYPE = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.aac': 'audio/aac', '.flac': 'audio/flac' };
const ai = createAI(config), state = newState('check');
console.log('Using:', ai.uses);
if (process.argv.length < 3) console.log('Add bill photos, voice recordings (30 seconds or less) or a message in quotes.');
for (const a of process.argv.slice(2)) {
  const mime = TYPE[extname(a).toLowerCase()], job = !mime ? 'text' : mime.startsWith('image') ? 'bill' : 'voice', t = Date.now();
  try {
    if (!ai[job]) throw new Error(`no key in .env for ${job}`);
    const r = job === 'text' ? await ai.text(state, a, new Date()) : await ai[job](state, mime, (await readFile(a)).toString('base64'), new Date());
    console.log(`\n${a}  (${job}, ${((Date.now() - t) / 1000).toFixed(1)}s)\n `, JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== 'heardOnly' && v !== undefined && v !== null && v !== false))));
  } catch (e) { console.log(`\n${a}  FAILED: ${e.message}`); process.exitCode = 1; }
}
