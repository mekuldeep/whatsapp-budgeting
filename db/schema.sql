-- Safe to run more than once.
create table if not exists users (
  id uuid primary key,
  channel text not null check (channel in ('web', 'whatsapp')),
  channel_id text not null,              -- web: random; whatsapp: Meta's user ID
  phone text,                            -- sign-in uses the owners table
  lang text not null default 'en',
  meta jsonb not null default '{}',      -- pending question, undo steps, learned categories, id counter
  created_at timestamptz not null default now(),
  unique (channel, channel_id)
);
create table if not exists budgets (
  user_id uuid not null references users on delete cascade,
  id text not null, name text not null, amount numeric(12,2) not null check (amount >= 0),
  kind text not null check (kind in ('monthly', 'goal')), month text not null, log jsonb,
  primary key (user_id, id)
);
create unique index if not exists budgets_name on budgets (user_id, lower(name));
create table if not exists entries (
  user_id uuid not null references users on delete cascade,
  id text not null, day date not null, at timestamptz not null, item text not null,
  amount numeric(12,2) not null check (amount > 0), cat text not null, source text not null,
  primary key (user_id, id)
);
alter table entries add column if not exists pay text; -- upi, credit, debit, card, bank or cash; empty when not known
alter table entries add column if not exists member text; -- the family member it was spent on: an id from users.meta.members
create index if not exists entries_day on entries (user_id, day);
create table if not exists transfers (
  user_id uuid not null references users on delete cascade,
  id text not null, at timestamptz not null, from_id text not null, to_id text not null,
  amount numeric(12,2) not null check (amount > 0), from_month text not null, to_month text not null,
  primary key (user_id, id),
  foreign key (user_id, from_id) references budgets (user_id, id),
  foreign key (user_id, to_id) references budgets (user_id, id)
);
create table if not exists messages (
  user_id uuid not null references users on delete cascade,
  client_id text not null,               -- a repeated delivery of the same message is answered once
  seq bigint generated always as identity,
  body jsonb not null, replies jsonb,    -- replies is null while the message is being handled
  created_at timestamptz not null default now(),
  primary key (user_id, client_id)
);
create index if not exists messages_seq on messages (user_id, seq);
create table if not exists owners ( -- web sign-in: the account that a number, or "email:" and an address, opens
  key text primary key, account uuid not null, sure boolean not null default false
);
create table if not exists codes ( -- one-time sign-in codes: a salted hash, wrong tries and when codes were sent
  email text primary key, body jsonb not null default '{}'
);
create table if not exists waiting ( -- requests for someone with no account yet. phone holds a number, "email:" and an address, or "invite:" and a link's code
  phone text not null, id text not null, body jsonb not null, at timestamptz not null default now(), primary key (phone, id)
);
create table if not exists tokens (      -- only a hash is stored, so a leaked table opens nothing
  hash text primary key, user_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('session', 'dashboard')), expires_at timestamptz not null
);
create table if not exists ai_usage (
  user_id uuid not null references users on delete cascade, day date not null, calls int not null default 0,
  primary key (user_id, day)
);
-- Supabase exposes public tables through its own API. With row level security on and no policies, only our server can read them.
alter table users enable row level security;
alter table budgets enable row level security;
alter table entries enable row level security;
alter table transfers enable row level security;
alter table messages enable row level security;
alter table tokens enable row level security;
alter table ai_usage enable row level security;
alter table waiting enable row level security;
alter table owners enable row level security;
alter table codes enable row level security;
