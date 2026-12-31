import { fonts } from './report/fonts.js';
import { config } from './config.js';
import { openDb, migrate } from './db.js';
import { createAI } from './ai/index.js';
import { brevo, gmail, mailer } from './email.js';
import tls from 'node:tls';
import { Duplex } from 'node:stream';
import { LOCAL_CODE, localCodes } from './local.js';
import { pgStore } from './store.js';
import { createService } from './service.js';
import { createHandler, listen } from './server.js';

const db = await openDb(config);
if (!config.databaseUrl) await migrate(db); // hosted databases are set up with "npm run migrate"
const ai = createAI(config);
const connect = async () => { const s = tls.connect({ host: 'smtp.gmail.com', port: 465, servername: 'smtp.gmail.com' }); await new Promise((ok, no) => { s.once('secureConnect', ok); s.once('error', no); }); return { ...Duplex.toWeb(s), close: () => s.destroy() }; };
const send = brevo({ key: config.brevoKey, from: config.brevoSender }) || gmail({ user: config.gmailUser, password: config.gmailPassword, connect }) || mailer({ key: config.resendKey, from: config.mailFrom });
const local = !send && !config.production; // no email service on your own computer: the code is always the same
const server = await listen(createHandler({ service: createService({ store: pgStore(db), ai, fonts, ...(local ? { codes: localCodes, send: async () => {} } : { send }), aiDailyLimit: config.aiDailyLimit }), ...config, ...(local && { perAddress: 1e6 }) }), config.port, local ? '127.0.0.1' : undefined);
console.log(`Hisaab is running at http://localhost:${config.port}`);
if (local) console.log(`Sign-in code: always ${LOCAL_CODE} here, and no email is sent`);
for (const [job, by] of Object.entries(ai.uses)) console.log(`AI for ${job}: ${by}${by === 'off' ? ' (add a key to .env)' : ''}`);
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { server.close(async () => { await db.close(); process.exit(0); }); server.closeIdleConnections(); });
