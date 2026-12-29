// Runs the same service on Cloudflare. Each user has their own Durable Object, with their own small database.
// The pages are static files (see scripts/build-cloudflare.mjs), so only /api requests reach this code.
import { DurableObject } from 'cloudflare:workers';
import { createAI } from '../ai/index.js';
import { createApi, sessionOf, bearerOf, failed } from '../http.js';
import { createService, fail } from '../service.js';
import { objectStore } from './store.js';

const INDIA = 5.5 * 3600e3; // Cloudflare's clock is always UTC
const ID = 64; // every secret starts with the ID of the user's object, then "_"
const nobody = { whoIs: async () => null }; // for visitors without a session

export class Account extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const ai = createAI({ cloudflareAI: env.AI, claudeKey: env.ANTHROPIC_API_KEY, claudeModel: env.CLAUDE_MODEL || 'claude-haiku-5-5', sarvamKey: env.SARVAM_API_KEY, geminiKey: env.GEMINI_API_KEY, geminiModel: env.GEMINI_MODEL || 'gemini-3.5-flash-lite' });
    const service = createService({ store: objectStore(ctx.storage), ai, aiDailyLimit: +env.AI_DAILY_LIMIT || 50, prefix: ctx.id.toString() + '_', shift: INDIA });
    this.api = createApi({ service, accessCode: env.APP_ACCESS_CODE, production: true });
  }
  fetch(req) { return this.api(req); }
}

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
        return await env.ACCOUNTS.get(env.ACCOUNTS.newUniqueId()).fetch(req);
      }
      const object = objectFor(env, path.startsWith('/api/dashboard') ? bearerOf(req) : sessionOf(req));
      return object ? await object.fetch(req) : await createApi({ service: nobody, accessCode: env.APP_ACCESS_CODE, production: true })(req);
    } catch (e) { return failed(e); }
  },
};
