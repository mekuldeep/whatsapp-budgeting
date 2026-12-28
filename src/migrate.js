import { config } from './config.js';
import { openDb, migrate } from './db.js';
const db = await openDb(config); await migrate(db); await db.close();
console.log('Database is ready.');
