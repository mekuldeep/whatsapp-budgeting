// The real server with a temporary database and fixed AI answers, for the browser test.
import { fonts } from '../src/report/fonts.js';
import { config } from '../src/config.js';
import { openDb, migrate } from '../src/db.js';
import { pgStore } from '../src/store.js';
import { createService } from '../src/service.js';
import { createHandler, listen } from '../src/server.js';
const db = await openDb({ dataDir: 'memory://' }); await migrate(db);
const ai = {
  text: async () => ({ intent: 'unknown' }), bill: async () => ({ intent: 'bill', shop: 'Cafe Gulmohar', amount: 472.5, cat: 'Food' }),
  voice: async (s, mime, data) => { const b = Buffer.from(data, 'base64'); return { intent: 'unknown', heard: b.toString('latin1', 0, 4) === 'RIFF' && b.readUInt32LE(24) === 16000 && b.length > 8000 ? 'auto 90' : '' }; },
};
await listen(createHandler({ service: createService({ store: pgStore(db), ai, fonts }), accessCode: 'team-code-1' }), config.port); console.log('ready');
