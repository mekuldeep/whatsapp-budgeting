import { fonts } from './report/fonts.js';
import { config } from './config.js';
import { openDb, migrate } from './db.js';
import { createAI } from './ai/index.js';
import { mailer } from './email.js';
import { pgStore } from './store.js';
import { createService } from './service.js';
import { createHandler, listen } from './server.js';

const db = await openDb(config);
if (!config.databaseUrl) await migrate(db); // hosted databases are set up with "npm run migrate"
const ai = createAI(config);
const send = mailer({ key: config.resendKey, from: config.mailFrom }) || (async (to, code) => console.log(`Sign-in code for ${to}: ${code}`)); // on your own computer the code is shown here
const server = await listen(createHandler({ service: createService({ store: pgStore(db), ai, fonts, send, aiDailyLimit: config.aiDailyLimit }), ...config }), config.port);
console.log(`Hisaab is running at http://localhost:${config.port}`);
for (const [job, by] of Object.entries(ai.uses)) console.log(`AI for ${job}: ${by}${by === 'off' ? ' (add a key to .env)' : ''}`);
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { server.close(async () => { await db.close(); process.exit(0); }); server.closeIdleConnections(); });
