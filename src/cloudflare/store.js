// The same jobs as src/store.js, for one user's own SQLite database inside a Durable Object. Every call here is synchronous,
// so nothing can come between reading an account and saving it.
import { newState } from '../core/engine.js';
import { metaOf } from '../store.js';

const KINDS = ['budgets', 'entries', 'transfers'];
export function objectStore(storage) {
  const q = (s, ...p) => storage.sql.exec(s, ...p).toArray();
  let ready = false; // tables are made with the account, so a visitor who never signs in leaves nothing behind
  const exists = () => ready || (ready = q("select 1 from sqlite_master where type = 'table' and name = 'account'").length > 0);
  const setup = () => {
    q('create table if not exists account (id text primary key, phone text not null, created_at text not null, lang text not null, meta text not null)');
    q('create table if not exists records (kind text not null, id text not null, body text not null, primary key (kind, id)) without rowid');
    q('create table if not exists tokens (hash text primary key, kind text not null, expires_at integer not null)');
    q('create table if not exists messages (seq integer primary key autoincrement, client_id text not null unique, body text not null, replies text, at integer not null)');
    q('create table if not exists ai_usage (day text primary key, calls integer not null)');
    ready = true;
  };
  const addToken = t => q('insert into tokens (hash, kind, expires_at) values (?, ?, ?)', t.hash, t.kind, t.expires.getTime());
  function load() {
    const [u] = exists() ? q('select * from account') : []; if (!u) return null;
    const meta = JSON.parse(u.meta), s = { ...newState(u.id, new Date(u.created_at)), ...meta, user: { id: u.id, welcomed: false, ...meta.user, phone: u.phone }, lang: u.lang, links: [] };
    for (const k of KINDS) s[k] = [];
    for (const r of q('select kind, body from records')) s[r.kind].push(JSON.parse(r.body));
    for (const k of KINDS) s[k].sort((a, b) => a.id.slice(1) - b.id.slice(1));
    return s;
  }
  function save(before, s) {
    for (const k of KINDS) {
      const now = new Map(s[k].map(x => [x.id, JSON.stringify(x)]));
      for (const id of before[k].keys()) if (!now.has(id)) q('delete from records where kind = ? and id = ?', k, id);
      for (const [id, body] of now) if (before[k].get(id) !== body) q('insert into records (kind, id, body) values (?, ?, ?) on conflict (kind, id) do update set body = excluded.body', k, id, body);
    }
    q('update account set lang = ?, meta = ?', s.lang, JSON.stringify(metaOf(s)));
  }
  return {
    createUser: (id, phone, t, now) => storage.transactionSync(() => {
      if (exists()) throw new Error('This account already exists.');
      setup(); q('insert into account (id, phone, created_at, lang, meta) values (?, ?, ?, ?, ?)', id, phone, now.toISOString(), 'en', '{}'); addToken(t);
    }),
    findToken(hash, kind) {
      const [r] = exists() ? q('select expires_at from tokens where hash = ? and kind = ?', hash, kind) : [];
      return r && { userId: 'me', expires: new Date(r.expires_at) };
    },
    dropToken: hash => { if (exists()) q("delete from tokens where hash = ? and kind = 'session'", hash); },
    load,
    change: (_, fn) => storage.transactionSync(() => {
      const s = load(); if (!s) return null;
      const before = Object.fromEntries(KINDS.map(k => [k, new Map(s[k].map(x => [x.id, JSON.stringify(x)]))])), r = fn(s);
      if (r.tokens.length) q('delete from tokens where expires_at < ?', Date.now());
      r.tokens.forEach(addToken); save(before, s);
      return r;
    }),
    takeCall: (_, day, limit) => q('insert into ai_usage (day, calls) values (?, 1) on conflict (day) do update set calls = calls + 1 where calls < ? returning calls', day, limit).length > 0,
    begin(_, id, body, perMinute) {
      const [old] = q('select replies from messages where client_id = ?', id);
      if (old) return old.replies ? { replies: JSON.parse(old.replies) } : { busy: true };
      if (q('select count(*) as n from (select at from messages order by seq desc limit ?) where at > ?', perMinute, Date.now() - 60000)[0].n >= perMinute) return { many: true };
      q('insert into messages (client_id, body, at) values (?, ?, ?)', id, JSON.stringify(body), Date.now()); return {};
    },
    finish: (_, id, replies) => { if (exists()) q('update messages set replies = ? where client_id = ?', JSON.stringify(replies), id); },
    note: (_, id, replies) => { q('insert into messages (client_id, body, replies, at) values (?, ?, ?, ?) on conflict (client_id) do nothing', id, '{"type":"note"}', JSON.stringify(replies), Date.now()); },
    notes: (_, after) => (exists() ? q("select seq, replies, at from messages where seq > ? and body = '{\"type\":\"note\"}' order by seq limit 50", after).map(r => ({ seq: r.seq, replies: JSON.parse(r.replies), at: new Date(r.at).toISOString() })) : []),
    drop: (_, id) => { if (exists()) q('delete from messages where client_id = ?', id); },
    me() {
      const [u] = exists() ? q('select phone from account') : []; if (!u) return null;
      const rows = q('select seq, body, replies, at from messages where replies is not null order by seq desc limit 40');
      return { phone: u.phone, history: rows.reverse().map(r => ({ seq: r.seq, body: JSON.parse(r.body), replies: JSON.parse(r.replies), at: new Date(r.at).toISOString() })) };
    },
    async erase() { await storage.deleteAll(); ready = false; },
  };
}
