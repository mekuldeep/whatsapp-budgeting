// Sends the sign-in code through Resend. from must be an address on a domain that is verified there. url is only changed by tests.
export function mailer({ key, from, url = 'https://api.resend.com/emails' }, fetcher = fetch) {
  if (!key || !from) return undefined;
  return async (to, code) => {
    const res = await fetcher(url, {
      method: 'POST', signal: AbortSignal.timeout(10000), headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'user-agent': 'hisaab/1.0' },
      body: JSON.stringify({ from: from.includes('<') ? from : `Hisaab <${from}>`, to: [to], subject: `${code} is your Hisaab code`, text: `Your Hisaab sign-in code is ${code}.\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email. Never share this code with anyone.`,
        html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#14241d;max-width:440px"><p style="font-size:20px;font-weight:bold;color:#0e6b4f;margin:0 0 16px">Hisaab</p><p style="margin:0 0 8px">Your sign-in code is</p><p style="font-size:34px;font-weight:bold;letter-spacing:6px;margin:0 0 16px">${code}</p><p style="margin:0;color:#5a6a62">It works for 10 minutes. If you did not ask for it, you can ignore this email. Never share this code with anyone.</p></div>` }),
    });
    if (!res.ok) { // the reason is logged without any email address. 422 means a bad address; anything else is our own setup or Resend itself
      const e = await res.json().catch(() => ({})), why = String(e.message || '').replace(/[^\s@<("']+@[^\s@>)"']+/g, '(email)').slice(0, 200);
      throw Object.assign(new Error(`Resend answered ${res.status} ${e.name || 'unknown'}: ${why}`), { address: res.status === 422 });
    }
  };
}
