// Runs the same service on Cloudflare. Each user has their own Durable Object, with their own small database.
// The pages are static files (see scripts/build-cloudflare.mjs), so only /api requests reach this code.
import { DurableObject } from 'cloudflare:workers';
import { createAI } from '../ai/index.js';
import { createApi, sessionOf, bearerOf, failed } from '../http.js';
import { createService, fail } from '../service.js';
import { objectStore } from './store.js';
import { createSignIn, makePin, tryPin } from '../pin.js';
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
    const service = createService({ store: this.store, ai, aiDailyLimit: +env.AI_DAILY_LIMIT || 50, prefix: ctx.id.toString() + '_', shift: INDIA, net: network(env, ctx.id.toString()), numbers: numbers(env), fonts });
    this.service = service;
    this.api = createApi({ service, accessCode: env.APP_ACCESS_CODE, production: true });
  }
  async fetch(req) { const r = await this.api(req); if (req.method === 'POST') { await this.known().catch(e => console.error('Number not registered yet:', e.message)); await this.retry(); } return r; }
  // Accounts made before family sharing existed register their number on their next message.
  async known() {
    if (await this.ctx.storage.get('known')) return; let phone; try { phone = this.store.load()?.user.phone; } catch { /* no account */ } if (!phone) return;
    const me = this.ctx.id.toString(); for (const ev of await this.env.PHONES.getByName(phone).join(me, true)) await this.service.receive('me', ev); await this.ctx.storage.put('known', true);
  }
  // Called after the number and PIN were checked. Gives a new session.
  open(phone) { return this.service.open('me', phone); }
  // Called by another person's object, never from the internet.
  receive(ev) { return this.service.receive('me', ev); }
  async retry() { if (!(await this.waiting())) return; if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 60000); }
  waiting() { if (this.service.posting.get('me') === 0) return false; try { return this.store.load()?.outbox?.length > 0; } catch { return false; } }
  async alarm() { if (this.waiting() && !(await this.service.flush('me'))) await this.ctx.storage.setAlarm(Date.now() + 10 * 60000); }
}
// One small object for each phone number: which account it opens, its PIN, and invites waiting for it.
export class Phone extends DurableObject {
  async find() { return (await this.ctx.storage.get('account')) || null; }
  async hold(ev) { const w = (await this.ctx.storage.get('waiting')) || []; if (!w.some(x => x.id === ev.id)) await this.ctx.storage.put('waiting', [...w, ev].slice(-20)); }
  async join(account, onlyIfFree) { const now = await this.ctx.storage.get('account'); if (now && now !== account && (onlyIfFree || (await this.ctx.storage.get('pin')))) return []; const w = (await this.ctx.storage.get('waiting')) || []; await this.ctx.storage.put('account', account); await this.ctx.storage.delete('waiting'); return w; }
  async leave(account) { if ((await this.ctx.storage.get('account')) === account) await this.ctx.storage.delete(['account', 'pin']); }
  async check(pin) {
    const rec = await this.ctx.storage.get('pin'); if (!rec) return { state: 'new', used: !!(await this.ctx.storage.get('account')) }; if (pin === null) return { state: 'pin' };
    const r = tryPin(rec, pin, Date.now()); await this.ctx.storage.put('pin', rec); return r.state === 'ok' ? { ...r, account: await this.ctx.storage.get('account') } : r;
  }
  async claim(account, pin, how) {
    if ((await this.ctx.storage.get('pin')) && !(how === 'mine' && (await this.ctx.storage.get('account')) === account)) return false;
    await this.ctx.storage.put({ account, pin: makePin(pin) }); return true;
  }
  async owns(account) { return !!(await this.ctx.storage.get('pin')) && (await this.ctx.storage.get('account')) === account; }
}
function network(env, me) {
  const phone = p => env.PHONES.getByName(p);
  return { address: () => me, find: p => phone(p).find(), hold: (p, ev) => phone(p).hold(ev), join: (p, account) => phone(p).join(account), leave: (p, account) => phone(p).leave(account), send: (account, ev) => env.ACCOUNTS.get(env.ACCOUNTS.idFromString(account)).receive(ev) };
}
const numbers = env => ({ check: (p, pin) => env.PHONES.getByName(p).check(pin), claim: (p, account, pin, how) => env.PHONES.getByName(p).claim(account, pin, how), owns: (p, account) => env.PHONES.getByName(p).owns(account) });
const signIn = env => createSignIn({ numbers: numbers(env), newId: () => env.ACCOUNTS.newUniqueId().toString(), open: (id, phone) => env.ACCOUNTS.get(env.ACCOUNTS.idFromString(id)).open(phone) });

function objectFor(env, secret) {
  if (!secret || secret[ID] !== '_') return null;
  try { return env.ACCOUNTS.get(env.ACCOUNTS.idFromString(secret.slice(0, ID))); } catch { return null; } // Cloudflare refuses IDs it did not make
}
export default {
  async fetch(req, env) {
    try {
      const path = new URL(req.url).pathname;
      if ((env.APP_ACCESS_CODE || '').length < 8 && path !== '/api/health') throw fail(503, 'This app is not set up yet: add APP_ACCESS_CODE (8 or more characters) in Cloudflare.');
      if (req.method === 'POST' && path === '/api/session') {
        if (!(await env.TRIES.limit({ key: req.headers.get('cf-connecting-ip') || 'unknown' })).success) throw fail(429, 'Too many tries. Please wait a minute.');
        return await createApi({ service: { ...nobody, signIn: signIn(env) }, accessCode: env.APP_ACCESS_CODE, production: true })(req);
      }
      const object = objectFor(env, path.startsWith('/api/dashboard') ? bearerOf(req) : sessionOf(req));
      return object ? await object.fetch(req) : await createApi({ service: nobody, accessCode: env.APP_ACCESS_CODE, production: true })(req);
    } catch (e) { return failed(e); }
  },
};
