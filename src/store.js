// Turns database rows into the engine's state and saves back only what changed.
import { newState } from './core/engine.js';

const byId = l => new Map(l.map(x => [x.id, x]));
export async function loadState(q, userId, lock) {
  const [u] = await q(`select id, phone, lang, meta, created_at from users where id = $1 ${lock ? 'for update' : ''}`, [userId]);
  if (!u) return null;
  const budgets = await q('select id, name, amount::float8 as amount, kind, month, log from budgets where user_id = $1', [userId]);
  const entries = await q(`select id, to_char(day, 'YYYY-MM-DD') as day, at, item, amount::float8 as amount, cat, source from entries where user_id = $1`, [userId]);
  const transfers = await q('select id, at, from_id as "from", to_id as "to", amount::float8 as amount, from_month as "fromMonth", to_month as "toMonth" from transfers where user_id = $1', [userId]);
  const num = x => +x.id.slice(1), order = (a, b) => num(a) - num(b), iso = x => ({ ...x, at: new Date(x.at).toISOString() });
  return {
    ...newState(u.id, new Date(u.created_at)), ...u.meta, user: { id: u.id, welcomed: false, ...u.meta.user }, lang: u.lang, links: [],
    budgets: budgets.map(({ log, ...b }) => (log ? { ...b, log } : b)).sort(order), entries: entries.map(iso).sort(order), transfers: transfers.map(iso).sort(order),
  };
}
export const snapshot = s => JSON.parse(JSON.stringify({ budgets: s.budgets, entries: s.entries, transfers: s.transfers }));

export async function saveState(q, userId, before, s) {
  const diff = k => {
    const a = byId(before[k]), b = byId(s[k]);
    return { gone: [...a.keys()].filter(i => !b.has(i)), put: [...b.values()].filter(x => JSON.stringify(a.get(x.id)) !== JSON.stringify(x)) };
  };
  const d = { transfers: diff('transfers'), entries: diff('entries'), budgets: diff('budgets') };
  for (const k of ['transfers', 'entries', 'budgets']) if (d[k].gone.length) await q(`delete from ${k} where user_id = $1 and id = any($2::text[])`, [userId, d[k].gone]);
  for (const b of d.budgets.put) await q(`insert into budgets (user_id, id, name, amount, kind, month, log) values ($1,$2,$3,$4,$5,$6,$7::jsonb)
    on conflict (user_id, id) do update set name = excluded.name, amount = excluded.amount, kind = excluded.kind, month = excluded.month, log = excluded.log`, [userId, b.id, b.name, b.amount, b.kind, b.month, b.log ? JSON.stringify(b.log) : null]);
  for (const e of d.entries.put) await q(`insert into entries (user_id, id, day, at, item, amount, cat, source) values ($1,$2,$3::date,$4::timestamptz,$5,$6,$7,$8)
    on conflict (user_id, id) do update set day = excluded.day, item = excluded.item, amount = excluded.amount, cat = excluded.cat`, [userId, e.id, e.day, e.at, e.item, e.amount, e.cat, e.source]);
  for (const t of d.transfers.put) await q(`insert into transfers (user_id, id, at, from_id, to_id, amount, from_month, to_month) values ($1,$2,$3::timestamptz,$4,$5,$6,$7,$8)
    on conflict (user_id, id) do nothing`, [userId, t.id, t.at, t.from, t.to, t.amount, t.fromMonth, t.toMonth]);
  await q('update users set lang = $2, meta = $3::jsonb where id = $1', [userId, s.lang, JSON.stringify({ seq: s.seq, undo: s.undo, learned: s.learned, pending: s.pending, user: { welcomed: s.user.welcomed } })]);
}
