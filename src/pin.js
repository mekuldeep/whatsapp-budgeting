// Sign-in for the web chat: one number opens one account, protected by a 4-digit PIN. WhatsApp will not need this, because it verifies numbers itself.
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { fail } from './service.js';

const TRIES = 5, LOCKS = [15, 60, 24 * 60]; // minutes; each lock in a row is longer
const mix = (pin, salt) => scryptSync(pin, Buffer.from(salt, 'base64'), 32, { N: 4096 });
export function makePin(pin) { const salt = randomBytes(16).toString('base64'); return { salt, hash: mix(pin, salt).toString('base64'), fails: 0, locks: 0, until: 0 }; }
// Checks one try. rec is changed in place and must be saved. -> { state: 'ok' | 'wrong' | 'locked', left, minutes }
export function tryPin(rec, pin, now) {
  const minutes = Math.ceil((rec.until - now) / 60000); if (minutes > 0) return { state: 'locked', minutes };
  if (timingSafeEqual(mix(String(pin), rec.salt), Buffer.from(rec.hash, 'base64'))) { rec.fails = rec.locks = 0; return { state: 'ok' }; }
  if (++rec.fails < TRIES) return { state: 'wrong', left: TRIES - rec.fails };
  const m = LOCKS[Math.min(rec.locks++, LOCKS.length - 1)]; rec.fails = 0; rec.until = now + m * 60000; return { state: 'locked', minutes: m };
}
export const goodPin = pin => {
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) throw fail(400, 'The PIN must be 4 digits.');
  if (/^(\d)\1{3}$/.test(pin) || ['1234', '4321', '0123', '2580'].includes(pin)) throw fail(400, 'That PIN is easy to guess. Choose another one.');
  return pin;
};
// numbers: check(phone, pin) and claim(phone, account, pin, how). open(account, phone) gives a session for that account and makes it if needed.
export function createSignIn({ numbers, open, newId }) {
  return async ({ phone, pin }) => {
    const clean = String(phone || '').replace(/\D/g, ''); if (clean.length !== 10) throw fail(400, 'Enter a 10-digit number.');
    const typed = pin === undefined || pin === null ? null : String(pin), r = await numbers.check(clean, typed);
    if (typed === null) return { next: r.state === 'new' ? 'new' : 'pin', used: !!r.used };
    if (r.state === 'locked') throw fail(429, `Too many wrong PINs. Try again in ${r.minutes > 90 ? Math.round(r.minutes / 60) + ' hours' : r.minutes === 1 ? '1 minute' : r.minutes + ' minutes'}.`);
    if (r.state === 'wrong') throw fail(403, `That PIN is not right. ${r.left === 1 ? '1 try' : r.left + ' tries'} left.`);
    if (r.state === 'ok') return { token: await open(r.account, clean) };
    const id = newId(); if (!await numbers.claim(clean, id, goodPin(typed), 'new')) throw fail(409, 'That number was just used. Please start again.');
    return { token: await open(id, clean) };
  };
}
