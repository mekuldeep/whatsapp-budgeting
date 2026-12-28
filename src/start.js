import { config } from './config.js';
import { openDb, migrate } from './db.js';
import { createAI } from './ai/index.js';
import { createService } from './service.js';
import { createHandler, listen } from './server.js';

const db = await openDb(config);
if (!config.databaseUrl) await migrate(db); // hosted databases are set up with "npm run migrate"
const ai = createAI(config);
const server = await listen(createHandler({ service: createService({ db, ai, aiDailyLimit: config.aiDailyLimit }), ...config }), config.port);
console.log(`Hisaab is running at http://localhost:${config.port}`);
console.log(ai ? `Voice notes and bills use ${config.geminiModel}.` : 'Voice notes and bills are off: add GEMINI_API_KEY to .env to turn them on.');
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { server.close(async () => { await db.close(); process.exit(0); }); server.closeIdleConnections(); });
