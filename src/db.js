// One kind of SQL everywhere: a hosted Postgres (such as Supabase) when DATABASE_URL is set,
// otherwise PGlite, which is Postgres stored in a local folder with nothing to install.
import { readFile, mkdir } from 'node:fs/promises';

export async function openDb({ databaseUrl, dataDir }) {
  if (databaseUrl) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 5 });
    pool.on('error', e => console.error('Database connection error:', e.message));
    return {
      query: async (s, p) => (await pool.query(s, p)).rows,
      async tx(fn) {
        const c = await pool.connect();
        try { await c.query('begin'); const r = await fn(async (s, p) => (await c.query(s, p)).rows); await c.query('commit'); return r; }
        catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
      },
      script: s => pool.query(s), close: () => pool.end(),
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  if (dataDir !== 'memory://') await mkdir(dataDir, { recursive: true });
  const db = await PGlite.create(dataDir);
  return {
    query: async (s, p) => (await db.query(s, p)).rows,
    tx: fn => db.transaction(t => fn(async (s, p) => (await t.query(s, p)).rows)),
    script: s => db.exec(s), close: () => db.close(),
  };
}
export const migrate = async db => db.script(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
