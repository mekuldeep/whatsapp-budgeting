// The real server with a temporary database and fixed AI answers, for the browser test.
import { createHash } from 'node:crypto';
import { fonts } from '../src/report/fonts.js';
import { config } from '../src/config.js';
import { openDb, migrate } from '../src/db.js';
import { pgStore } from '../src/store.js';
import { createService } from '../src/service.js';
import { createHandler, listen } from '../src/server.js';
const db = await openDb({ dataDir: 'memory://' }); await migrate(db);
const store = pgStore(db), real = store.codes.start; store.codes.start = async e => { const r = await real(e); if (r.code) await db.query("update codes set body = $2::jsonb where email = $1", [e, JSON.stringify(fixed())]); return r; }; // the code is always 123456 here
const fixed = () => ({ salt: 'c2FsdA==', hash: createHash('sha256').update('c2FsdA==123456').digest('base64'), until: Date.now() + 6e5, tries: 0, sent: [Date.now()] });
const ai = {
  text: async () => ({ intent: 'unknown' }), bill: async () => ({ intent: 'bill', shop: 'Cafe Gulmohar', amount: 472.5, cat: 'Food' }),
  voice: async (s, mime, data) => { const b = Buffer.from(data, 'base64'); return { intent: 'unknown', heard: b.toString('latin1', 0, 4) === 'RIFF' && b.readUInt32LE(24) === 16000 && b.length > 8000 ? 'auto 90' : '' }; },
};
await listen(createHandler({ service: createService({ store, ai, fonts, send: async () => {} }), perAddress: 1e6 }), config.port); console.log('ready');
