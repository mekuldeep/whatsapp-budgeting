// Sends the sign-in code: through Brevo when its key is set, otherwise a Gmail account, otherwise Resend.
const words = code => ({
  subject: `${code} is your Hisaab code`, text: `Your Hisaab sign-in code is ${code}.\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email. Never share this code with anyone.`,
  html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#14241d;max-width:440px"><p style="font-size:20px;font-weight:bold;color:#0e6b4f;margin:0 0 16px">Hisaab</p><p style="margin:0 0 8px">Your sign-in code is</p><p style="font-size:34px;font-weight:bold;letter-spacing:6px;margin:0 0 16px">${code}</p><p style="margin:0;color:#5a6a62">It works for 10 minutes. If you did not ask for it, you can ignore this email. Never share this code with anyone.</p></div>`,
});
const hide = s => String(s || '').replace(/[^\s@<("']+@[^\s@>)"']+/g, '(email)').slice(0, 200); // reasons are logged without any email address
const refused = (why, address) => Object.assign(new Error(why), { address }); // address: true when the address itself was the problem

// Brevo. from is an address confirmed there under Senders. Without it, a confirmed one is looked up, which a key that may only send cannot do. url is only changed by tests.
export function brevo({ key, from, url = 'https://api.brevo.com/v3' }, fetcher = fetch) {
  key = String(key || '').trim(); if (!key) return undefined;
  let sender = String(from || '').trim();
  const call = async (path, body) => {
    const res = await fetcher(url + path, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(10000), headers: { 'api-key': key, accept: 'application/json', 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const r = await res.json().catch(() => ({}));
    if (!res.ok) throw refused(`Brevo answered ${res.status} ${r.code || 'unknown'}: ${hide(r.message)}`, res.status === 400 && /\bin to\b/i.test(r.message || ''));
    return r;
  };
  return async (to, code) => {
    if (!sender) { const ready = ((await call('/senders')).senders || []).filter(s => s.active); sender = (ready.find(s => /hisaab/i.test(s.name)) || ready[0])?.email; }
    if (!sender) throw refused('Brevo has no confirmed sender. Add one under Senders.');
    const w = words(code); await call('/smtp/email', { sender: { name: 'Hisaab', email: sender }, to: [{ email: to }], subject: w.subject, textContent: w.text, htmlContent: w.html });
  };
}

// Resend. from must be an address on a domain that is verified there. url is only changed by tests.
export function mailer({ key, from, url = 'https://api.resend.com/emails' }, fetcher = fetch) {
  if (!key || !from) return undefined;
  return async (to, code) => {
    const res = await fetcher(url, {
      method: 'POST', signal: AbortSignal.timeout(10000), headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'user-agent': 'hisaab/1.0' },
      body: JSON.stringify({ from: from.includes('<') ? from : `Hisaab <${from}>`, to: [to], ...words(code) }),
    });
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw refused(`Resend answered ${res.status} ${e.name || 'unknown'}: ${hide(e.message)}`, res.status === 422); }
  };
}

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
export function letter(user, to, code, now = new Date()) {
  const w = words(code), mark = 'hisaab-' + crypto.randomUUID(), part = (type, body) => `--${mark}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(body).replace(/.{76}(?=.)/g, '$&\r\n')}\r\n`;
  return `From: Hisaab <${user}>\r\nTo: <${to}>\r\nSubject: ${w.subject}\r\nDate: ${now.toUTCString().replace('GMT', '+0000')}\r\nMessage-ID: <${crypto.randomUUID()}@${user.split('@')[1]}>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary="${mark}"\r\n\r\n${part('text/plain', w.text)}${part('text/html', w.html)}--${mark}--\r\n`;
}
// Gmail, with an app password (not the account's own password). connect() opens an encrypted connection to smtp.gmail.com, port 465,
// and gives { readable, writable, close }. Node and Cloudflare each have their own way to do that.
export function gmail({ user, password, connect }) {
  user = String(user || '').trim(); password = String(password || '').replace(/\s/g, ''); if (!user || !password) return undefined;
  return async (to, code) => {
    if (!/^[\x21-\x7e]+$/.test(to)) throw refused('Gmail cannot send to this address', true);
    const s = await connect(), reader = s.readable.getReader(), writer = s.writable.getWriter(), read = new TextDecoder(), write = new TextEncoder(); let buffer = '', timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(refused('Gmail did not answer in time')), 12000); });
    const answer = async () => { for (;;) { const m = /^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\r?\n/.exec(buffer); if (m) { buffer = buffer.slice(m[0].length); return { code: +m[1], text: m[0] }; } const { value, done } = await reader.read(); if (done) throw refused('Gmail closed the connection'); buffer += read.decode(value, { stream: true }); } };
    const say = async (line, want, name, address) => { if (line) await writer.write(write.encode(line + '\r\n')); const r = await answer(); if (r.code !== want) throw refused(`Gmail refused ${name}: ${hide(r.text.replace(/\s+/g, ' '))}`, !!address && [501, 550, 553].includes(r.code)); };
    try {
      await Promise.race([late, (async () => {
        await say('', 220, 'the connection'); await say('EHLO hisaab', 250, 'the greeting'); await say('AUTH PLAIN ' + b64(`\0${user}\0${password}`), 235, 'the app password');
        await say(`MAIL FROM:<${user}>`, 250, 'the sender'); await say(`RCPT TO:<${to}>`, 250, 'the receiver', true); await say('DATA', 354, 'the email'); await say(letter(user, to, code) + '.', 250, 'the email');
        await writer.write(write.encode('QUIT\r\n')).catch(() => {});
      })()]);
    } finally { clearTimeout(timer); try { await s.close(); } catch { /* already closed */ } }
  };
}
