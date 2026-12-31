// Sign-in for the web chat: name, mobile number and an optional email, then an OTP. WhatsApp will not need this, because it verifies numbers itself.
// FOR TESTING ONLY: the OTP is one fixed code (TEST_OTP) and nothing is sent, so it does not prove who someone is. Send a real, one-time code before
// real customers use this. The real code must go to the email when the email picks the account, and to the number when the number does.
import { fail } from './service.js';

export function details({ name, phone, email }) {
  const n = String(name ?? '').replace(/[\p{C}*_~`<>]/gu, ' ').replace(/\s+/g, ' ').trim(), p = String(phone ?? '').replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, ''), e = String(email ?? '').trim().toLowerCase();
  if (!/\p{L}/u.test(n)) throw fail(400, 'Enter your name.'); if (p.length !== 10) throw fail(400, 'Enter a 10-digit mobile number.');
  if (e && (e.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e))) throw fail(400, 'That email does not look right. Correct it, or leave it empty.');
  return { name: n.slice(0, 24).trim(), phone: p, email: e };
}
// owners: find(key) -> account or null, and claim(key, account) -> the account that has the key now. A key is a number, or "email:" and an address.
// open(account, who) gives a session for that account and makes it if needed.
export function createSignIn({ owners, open, newId, otp }) {
  return async (b, onWrong) => {
    const who = details(b), typed = b.otp === undefined || b.otp === null ? null : String(b.otp).trim(); if (typed === null) return { next: 'otp' };
    if (!otp || typed !== otp) { onWrong?.(); throw fail(403, 'That OTP is not right.'); }
    const mail = who.email && 'email:' + who.email; // the email opens its account on any number; without one, the number does
    const account = (mail && await owners.find(mail)) || await owners.find(who.phone) || await owners.claim(mail || who.phone, newId());
    for (const key of [mail, who.phone]) if (key) await owners.claim(key, account);
    return { token: await open(account, who) };
  };
}
