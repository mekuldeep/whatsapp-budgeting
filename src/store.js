// All reading and saving in Postgres: turns rows into the engine's state and saves back only what changed.
// src/cloudflare/store.js does the same jobs on Cloudflare.
import { newState } from './core/engine.js';
import { issue, verify } from './signin.js';

const byId = l => new Map(l.map(x => [x.id, x]));
export async function loadState(q, userId, lock) {
  const [u] = await q(`select id, phone, lang, meta, created_at from users where id = $1 ${lock ? 'for update' : ''}`, [userId]);
  if (!u) return null;
  const budgets = await q('select id, name, amount::float8 as amount, kind, month, log from budgets where user_id = $1', [userId]);
  const entries = await q(`select id, to_char(day, 'YYYY-MM-DD') as day, at, item, amount::float8 as amount, cat, source, pay, member from entries where user_id = $1`, [userId]);
  const transfers = await q('select id, at, from_id as "from", to_id as "to", amount::float8 as amount, from_month as "fromMonth", to_month as "toMonth" from transfers where user_id = $1', [userId]);
  const num = x => +x.id.slice(1), order = (a, b) => num(a) - num(b), iso = x => ({ ...x, at: new Date(x.at).toISOString() });
  return {
    ...newState(u.id, new Date(u.created_at)), ...u.meta, user: { id: u.id, welcomed: false, ...u.meta.user, phone: u.phone }, lang: u.lang, links: [],
    budgets: budgets.map(({ log, ...b }) => (log ? { ...b, log } : b)).sort(order), entries: entries.map(iso).sort(order), transfers: transfers.map(iso).sort(order),
  };
}
// Everything about an account that is not in its own table.
export const metaOf = s => ({ seq: s.seq, undo: s.undo, learned: s.learned, pending: s.pending, family: s.family, shares: s.shares, outbox: s.outbox, seen: s.seen, invites: s.invites, members: s.members, notkin: s.notkin, user: { welcomed: s.user.welcomed, name: s.user.name, email: s.user.email, inv: s.user.inv } });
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
  for (const e of d.entries.put) await q(`insert into entries (user_id, id, day, at, item, amount, cat, source, pay, member) values ($1,$2,$3::date,$4::timestamptz,$5,$6,$7,$8,$9,$10)
    on conflict (user_id, id) do update set day = excluded.day, item = excluded.item, amount = excluded.amount, cat = excluded.cat, pay = excluded.pay, member = excluded.member`, [userId, e.id, e.day, e.at, e.item, e.amount, e.cat, e.source, e.pay || null, e.member || null]);
  for (const t of d.transfers.put) await q(`insert into transfers (user_id, id, at, from_id, to_id, amount, from_month, to_month) values ($1,$2,$3::timestamptz,$4,$5,$6,$7,$8)
    on conflict (user_id, id) do nothing`, [userId, t.id, t.at, t.from, t.to, t.amount, t.fromMonth, t.toMonth]);
  await q('update users set lang = $2, meta = $3::jsonb where id = $1', [userId, s.lang, JSON.stringify(metaOf(s))]);
}

export function pgStore(db) {
  const addToken = (q, userId, t) => q('insert into tokens (hash, user_id, kind, expires_at) values ($1,$2,$3,$4::timestamptz)', [t.hash, userId, t.kind, t.expires.toISOString()]);
  return {
    createUser: (userId, phone, t, now) => db.tx(async q => {
      await q("insert into users (id, channel, channel_id, phone) values ($1, 'web', $2, $3)", [userId, globalThis.crypto.randomUUID(), phone]);
      await q('delete from tokens where expires_at < $1::timestamptz', [now.toISOString()]);
      await addToken(q, userId, t);
    }),
    async findToken(hash, kind) {
      const [r] = await db.query('select user_id, expires_at from tokens where hash = $1 and kind = $2', [hash, kind]);
      return r && { userId: r.user_id, expires: new Date(r.expires_at) };
    },
    dropToken: hash => db.query("delete from tokens where hash = $1 and kind = 'session'", [hash]),
    load: userId => loadState(db.query, userId),
    // fn changes the state and returns { out, tokens }. The row lock keeps two messages from overwriting each other. Null means there is no such account.
    change: (userId, fn) => db.tx(async q => {
      const s = await loadState(q, userId, true); if (!s) return null;
      const before = snapshot(s), r = fn(s);
      for (const t of r.tokens) await addToken(q, userId, t);
      await saveState(q, userId, before, s);
      return r;
    }),
    async takeCall(userId, day, limit) {
      const [r] = await db.query('insert into ai_usage (user_id, day, calls) values ($1, $2::date, 1) on conflict (user_id, day) do update set calls = ai_usage.calls + 1 where ai_usage.calls < $3 returning calls', [userId, day, limit]);
      return !!r;
    },
    // Claims a message so a repeated delivery is answered once.
    async begin(userId, id, body, perMinute) {
      const [n] = await db.query("select count(*)::int as n from messages where user_id = $1 and created_at > now() - interval '1 minute'", [userId]);
      const [old] = await db.query('select replies from messages where user_id = $1 and client_id = $2', [userId, id]);
      if (old) return old.replies ? { replies: old.replies } : { busy: true };
      if (n.n >= perMinute) return { many: true };
      const [claimed] = await db.query('insert into messages (user_id, client_id, body) values ($1,$2,$3::jsonb) on conflict do nothing returning client_id', [userId, id, JSON.stringify(body)]);
      return claimed ? {} : { busy: true };
    },
    finish: (userId, id, replies) => db.query('update messages set replies = $3::jsonb where user_id = $1 and client_id = $2', [userId, id, JSON.stringify(replies)]),
    note: (userId, id, replies) => db.query("insert into messages (user_id, client_id, body, replies) values ($1,$2,'{\"type\":\"note\"}'::jsonb,$3::jsonb) on conflict do nothing", [userId, id, JSON.stringify(replies)]),
    notes: (userId, after) => db.query("select seq::int as seq, replies, created_at as at from messages where user_id = $1 and seq > $2 and body->>'type' = 'note' order by seq limit 50", [userId, after]),
    // Which account a number or an email opens.
    owners: {
      get: async key => (await db.query('select account, sure from owners where key = $1', [key]))[0] || null,
      claim: async (key, account, sure = false) => (await db.query(`insert into owners (key, account, sure) values ($1,$2,$3) on conflict (key) do update set
        account = case when excluded.sure and not owners.sure then excluded.account else owners.account end, sure = owners.sure or (excluded.sure and true) returning account`, [key, account, sure]))[0].account,
    },
    // The one-time code of each email (see signin.js).
    codes: {
      start: email => db.tx(async q => { await q('insert into codes (email) values ($1) on conflict do nothing', [email]); const [c] = await q('select body from codes where email = $1 for update', [email]), { rec, ...r } = issue(c.body, Date.now()); await q('update codes set body = $2::jsonb where email = $1', [email, JSON.stringify(rec)]); return r; }),
      check: (email, typed) => db.tx(async q => { const [c] = await q('select body from codes where email = $1 for update', [email]), { rec, ...r } = verify(c?.body, typed, Date.now()); if (c) await q('update codes set body = $2::jsonb where email = $1', [email, JSON.stringify(rec)]); return r; }),
      clear: email => db.query("update codes set body = body - 'hash' where email = $1", [email]),
    },
    // How accounts reach each other.
    net: {
      find: async phone => (await db.query('select u.id from users u left join owners o on o.account = u.id and o.key = u.phone where u.phone = $1 order by o.account is null, u.created_at desc limit 1', [phone]))[0]?.id || null,
      hold: (phone, ev) => db.query('insert into waiting (phone, id, body) values ($1,$2,$3::jsonb) on conflict do nothing', [phone, ev.id, JSON.stringify(ev)]),
      join: async phone => (await db.query('delete from waiting where phone = $1 returning body', [phone])).map(r => r.body),
      take: async key => (await db.query('delete from waiting where phone = $1 returning body', [key])).map(r => r.body),
      leave: (key, account) => db.query('delete from owners where key = $1 and account = $2', [key, account]), address: userId => userId, send: null, // on Postgres the service delivers to the other account itself
    },
    drop: (userId, id) => db.query('delete from messages where user_id = $1 and client_id = $2', [userId, id]),
    async me(userId) {
      const [u] = await db.query('select phone from users where id = $1', [userId]); if (!u) return null;
      const rows = await db.query('select seq::int as seq, body, replies, created_at as at from messages where user_id = $1 and replies is not null order by seq desc limit 40', [userId]);
      return { phone: u.phone, history: rows.reverse() };
    },
    erase: userId => db.query('delete from users where id = $1', [userId]),
  };
}
