// Runs the same service on Cloudflare. Each user has their own Durable Object, with their own small database.
// The pages are static files (see scripts/build-cloudflare.mjs), so only /api requests reach this code.
import { DurableObject } from 'cloudflare:workers';
import { createAI } from '../ai/index.js';
import { createApi, sessionOf, bearerOf, failed } from '../http.js';
import { createService, fail } from '../service.js';
import { objectStore } from './store.js';
import { createSignIn, issue, verify } from '../signin.js';
import { brevo, gmail, mailer } from '../email.js';
import { connect } from 'cloudflare:sockets';
import regular from '../report/fonts/Mukta-Regular.ttf';
import bold from '../report/fonts/Mukta-Bold.ttf';

const fonts = () => ({ regular: new Uint8Array(regular), bold: new Uint8Array(bold) });

const INDIA = 5.5 * 3600e3; // Cloudflare's clock is always UTC
const ID = 64; // every secret starts with the ID of the user's object, then "_"
const nobody = { whoIs: async () => null }; // for visitors without a session

export class Account extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const ai = createAI({ cloudflareAI: env.AI, claudeKey: env.ANTHROPIC_API_KEY, claudeModel: env.CLAUDE_MODEL || 'claude-haiku-5-5', sarvamKey: env.SARVAM_API_KEY, geminiKey: env.GEMINI_API_KEY, geminiModel: env.GEMINI_MODEL || 'gemini-3.5-flash-lite' });
    this.store = objectStore(ctx.storage);
    const service = createService({ store: this.store, ai, aiDailyLimit: +env.AI_DAILY_LIMIT || 50, prefix: ctx.id.toString() + '_', shift: INDIA, net: network(env, ctx.id.toString()), ...doors(env), fonts });
    this.service = service;
    this.api = createApi({ service, production: true });
  }
  async fetch(req) { const r = await this.api(req); if (req.method === 'POST') { await this.known().catch(e => console.error('Number not registered yet:', e.message)); await this.retry(); } return r; }
  // Accounts made before family sharing existed register their number on their next message.
  async known() {
    if (await this.ctx.storage.get('known')) return; let phone; try { phone = this.store.load()?.user.phone; } catch { /* no account */ } if (!phone) return;
    const me = this.ctx.id.toString(); for (const ev of await this.env.PHONES.getByName(phone).join(me)) await this.service.receive('me', ev); await this.ctx.storage.put('known', true);
  }
  // Called when sign-in has chosen this account. Gives a new session.
  open(who) { return this.service.open('me', who); }
  // Called by another person's object, never from the internet.
  receive(ev) { return this.service.receive('me', ev); }
  async retry() { if (!(await this.waiting())) return; if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 60000); }
  waiting() { if (this.service.posting.get('me') === 0) return false; try { return this.store.load()?.outbox?.length > 0; } catch { return false; } }
  async alarm() { if (this.waiting() && !(await this.service.flush('me'))) await this.ctx.storage.setAlarm(Date.now() + 10 * 60000); }
}
// One small object for each phone number, for each email ("email:" and the address) and for each invite link ("invite:" and its code): which account it opens, and requests waiting for it.
export class Phone extends DurableObject {
  async find() { return (await this.ctx.storage.get('account')) || null; }
  async hold(ev) { const w = (await this.ctx.storage.get('waiting')) || []; if (!w.some(x => x.id === ev.id)) await this.ctx.storage.put('waiting', [...w, ev].slice(-20)); }
  async get() { const account = await this.ctx.storage.get('account'); return account ? { account, sure: !!(await this.ctx.storage.get('sure')) } : null; }
  // The first account keeps it, unless that one has no proved email and the new one has. Returns the account that has it now.
  async claim(account, sure = false) { const now = await this.get(); if (now && now.account !== account && !(sure && !now.sure)) return now.account; await this.ctx.storage.put({ account, sure: sure || !!now?.sure }); return account; }
  // The one-time code of an email (see signin.js).
  async start() { const { rec, ...r } = issue(await this.ctx.storage.get('code'), Date.now()); await this.ctx.storage.put('code', rec); return r; }
  async check(typed) { const { rec, ...r } = verify(await this.ctx.storage.get('code'), typed, Date.now()); if (rec) await this.ctx.storage.put('code', rec); return r; }
  async clear() { const { hash, ...rec } = (await this.ctx.storage.get('code')) || {}; await this.ctx.storage.put('code', rec); }
  async join(account) { if ((await this.claim(account)) !== account) return []; const w = (await this.ctx.storage.get('waiting')) || []; await this.ctx.storage.delete('waiting'); return w; }
  async take() { const w = (await this.ctx.storage.get('waiting')) || []; await this.ctx.storage.delete('waiting'); return w; }
  async leave(account) { if ((await this.ctx.storage.get('account')) === account) await this.ctx.storage.delete(['account', 'sure']); }
}
function network(env, me) {
  const phone = p => env.PHONES.getByName(p);
  return { address: () => me, find: p => phone(p).find(), hold: (p, ev) => phone(p).hold(ev), join: (p, account) => phone(p).join(account), take: key => phone(key).take(), leave: (p, account) => phone(p).leave(account), send: (account, ev) => env.ACCOUNTS.get(env.ACCOUNTS.idFromString(account)).receive(ev) };
}
const owner = (env, key) => env.PHONES.getByName(key);
async function dial(env) { // always encrypted; only the local check (npm run test:cloudflare) uses another address
  const s = env.SMTP_TEST_PORT ? connect({ hostname: '127.0.0.1', port: +env.SMTP_TEST_PORT }) : connect({ hostname: 'smtp.gmail.com', port: 465 }, { secureTransport: 'on', allowHalfOpen: false }); await s.opened; return s;
}
const doors = env => ({ // what sign-in needs, both for visitors and for someone adding an email
  send: brevo({ key: env.BREVO_API_KEY, from: env.BREVO_SENDER_EMAIL }) || gmail({ user: env.GMAIL_USER, password: env.GMAIL_APP_PASSWORD, connect: () => dial(env) }) || mailer({ key: env.RESEND_API_KEY, from: env.MAIL_FROM }), owners: { get: k => owner(env, k).get(), claim: (k, account, sure) => owner(env, k).claim(account, sure) },
  codes: { start: e => owner(env, 'email:' + e).start(), check: (e, typed) => owner(env, 'email:' + e).check(typed), clear: e => owner(env, 'email:' + e).clear() },
});
const signIn = env => createSignIn({ ...doors(env), newId: () => env.ACCOUNTS.newUniqueId().toString(), open: (id, who) => env.ACCOUNTS.get(env.ACCOUNTS.idFromString(id)).open(who) }).signIn;

function objectFor(env, secret) {
  if (!secret || secret[ID] !== '_') return null;
  try { return env.ACCOUNTS.get(env.ACCOUNTS.idFromString(secret.slice(0, ID))); } catch { return null; } // Cloudflare refuses IDs it did not make
}
export default {
  async fetch(req, env) {
    try {
      const path = new URL(req.url).pathname;
      if (req.method === 'POST' && path === '/api/session') {
        if (!(await env.TRIES.limit({ key: req.headers.get('cf-connecting-ip') || 'unknown' })).success) throw fail(429, 'Too many tries. Please wait a minute.');
        return await createApi({ service: { ...nobody, signIn: signIn(env) }, production: true })(req);
      }
      const object = objectFor(env, path.startsWith('/api/dashboard') ? bearerOf(req) : sessionOf(req));
      return object ? await object.fetch(req) : await createApi({ service: nobody, production: true })(req);
    } catch (e) { return failed(e); }
  },
};
