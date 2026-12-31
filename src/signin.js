// Sign-in for the web chat. Creating an account asks for a name, email and mobile number. Signing in asks only for the email. Both then need a one-time
// code sent to the email. The email is what is proved, so the email opens the account. The number is only used so that family members can find the person. WhatsApp will not need any of this, because it verifies numbers itself.
import { randomInt, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { fail } from './service.js';

const MINUTE = 60000, LIFE = 10 * MINUTE, AGAIN = 45000, PER_HOUR = 5, TRIES = 5;
const mix = (code, salt) => createHash('sha256').update(salt + code).digest();
// One email's code. rec is what is saved for it. Only a hash of the code is kept.
export function issue(rec, now) { // -> { rec, code } or { rec, wait } when one was sent a moment ago, or { rec, many }
  const sent = (rec?.sent || []).filter(t => t > now - 60 * MINUTE); if (rec?.hash && sent.at(-1) > now - AGAIN) return { rec, wait: true }; if (sent.length >= PER_HOUR) return { rec, many: true };
  const code = String(randomInt(1e6)).padStart(6, '0'), salt = randomBytes(12).toString('base64'); return { code, rec: { salt, hash: mix(code, salt).toString('base64'), until: now + LIFE, tries: 0, sent: [...sent, now] } };
}
export function verify(rec, typed, now) { // -> { rec, state: 'ok' | 'wrong' | 'old', left }
  if (!rec?.hash || rec.until < now || rec.tries >= TRIES) return { rec, state: 'old' };
  if (timingSafeEqual(mix(typed, rec.salt), Buffer.from(rec.hash, 'base64'))) return { rec: { sent: rec.sent }, state: 'ok' }; // works once
  const tries = rec.tries + 1; return { rec: { ...rec, tries }, state: tries >= TRIES ? 'old' : 'wrong', left: TRIES - tries };
}
const cleanEmail = v => { const e = String(v ?? '').trim().toLowerCase(); if (!e) throw fail(400, 'Enter your email.'); if (e.length > 120 || !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;.]{2,}$/.test(e)) throw fail(400, 'That email does not look right.'); return e; };
export function details({ name, phone, email }) {
  const n = String(name ?? '').replace(/[\p{C}*_~`<>]/gu, ' ').replace(/\s+/g, ' ').trim(), p = String(phone ?? '').replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
  if (!/\p{L}/u.test(n)) throw fail(400, 'Enter your name.'); if (p.length !== 10) throw fail(400, 'Enter a 10-digit mobile number.'); return { name: n.slice(0, 24).trim(), phone: p, email: cleanEmail(email) };
}
// codes: start(email) and check(email, typed), saving the records above. send(email, code) delivers one.
// owners: get(key) -> { account, sure } or null, claim(key, account, sure) -> the account that has the key now. A key is a number, or "email:" and an address.
// "sure" means the account has a proved email. An account without one gives up its number to an account that has.
export function createSignIn({ codes, owners, send, open, newId }) {
  const given = b => (b.otp === undefined || b.otp === null ? null : String(b.otp).replace(/\s/g, ''));
  async function ask(email) {
    if (!send) throw fail(503, 'Email sign-in is not set up yet.');
    const r = await codes.start(email); if (r.many) throw fail(429, 'Too many codes were sent to this email. Please try again in an hour.');
    if (r.code) try { await send(email, r.code); } catch (e) { console.error('Sign-in email failed:', e.message); await codes.clear(email); throw e.address ? fail(400, 'The email could not be sent. Check the address and try again.') : fail(502, 'We cannot send codes right now. Your details are fine. Please try again later.'); }
    return { next: 'otp', ...(r.test && { test: r.test }) }; // test: the fixed code on your own computer (see local.js)
  }
  async function prove(email, typed) {
    const r = await codes.check(email, typed); if (r.state === 'old') throw fail(403, 'That code has expired. Get a new one.'); if (r.state === 'wrong') throw fail(403, `That code is not right. ${r.left === 1 ? '1 try' : r.left + ' tries'} left.`);
  }
  const taken = async (phone, account) => { const o = await owners.get(phone); return !!o?.sure && o.account !== account; };
  return {
    // With only an email this signs in. With a name or number too, it creates an account.
    async signIn(b) {
      const create = b.name !== undefined || b.phone !== undefined, who = create ? details(b) : { email: cleanEmail(b.email) }, typed = given(b), mail = 'email:' + who.email, had = (await owners.get(mail))?.account;
      if (create && had) throw fail(409, 'This email already has an account. Please sign in.');
      if (!create && !had) throw fail(404, 'No account uses this email. Please create one.');
      if (create && await taken(who.phone)) throw fail(409, 'This number is already used with another email. Sign in with that email, or use another number.');
      if (typed === null) return ask(who.email);
      await prove(who.email, typed);
      const account = had || newId(), token = await open(account, who); if (!token) throw fail(404, 'No account uses this email. Please create one.');
      if (create) { await owners.claim(mail, account, true); await owners.claim(who.phone, account, true); } // last, so that a failure before this leaves the email free to try again
      return { token };
    },
    // For someone who is signed in to an account made before emails were asked.
    async addEmail(b, account, phone) {
      const email = cleanEmail(b.email), typed = given(b), mail = 'email:' + email, other = async () => { const o = await owners.get(mail); return o && o.account !== account; };
      if (await other()) throw fail(409, 'That email already opens another Hisaab account. Use a different one.');
      if (typed === null) return ask(email);
      await prove(email, typed); if (await owners.claim(mail, account, true) !== account) throw fail(409, 'That email already opens another Hisaab account. Use a different one.');
      await owners.claim(phone, account, true); return { email };
    },
  };
}
