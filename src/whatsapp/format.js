// Turns the bot's replies into WhatsApp Cloud API messages. The bot may use only what this file can send:
// text, up to 3 reply buttons, a list of up to 10 rows, or one link button. Limits are from Meta's documentation.
export const LIMITS = { text: 4096, body: 1024, listBody: 4096, buttons: 3, button: 20, rows: 10, row: 24, desc: 72, buttonId: 256, rowId: 200 };
const size = s => [...s].length;
function parts(text, max) { // splits at a line break when a text is too long
  const out = []; let t = text;
  while (size(t) > max) { const c = [...t].slice(0, max).join(''), i = c.lastIndexOf('\n') > max / 2 ? c.lastIndexOf('\n') : c.length; out.push(t.slice(0, i)); t = t.slice(i).trimStart(); }
  return [...out, t];
}
const must = (ok, what) => { if (!ok) throw new Error('WhatsApp does not allow this: ' + what); };

export function toWhatsApp(reply, { to, dashboardUrl, siteUrl, fileId }) { // fileId: a file is uploaded to Meta first, which gives it an id
  const wrap = x => ({ messaging_product: 'whatsapp', recipient_type: 'individual', to, ...x }), plain = t => wrap({ type: 'text', text: { body: t, preview_url: false } });
  if (reply.join) { // the link is in the text, to copy, and the button opens WhatsApp to pick who gets it
    const url = `${siteUrl}/#join=${reply.join.code}`; reply = { ...reply, text: reply.text.replace('{link}', () => url) }; must(size(reply.text) <= LIMITS.body && !reply.buttons && !reply.list, 'a long invite');
    return [wrap({ type: 'interactive', interactive: { type: 'cta_url', body: { text: reply.text }, action: { name: 'cta_url', parameters: { display_text: 'Share on WhatsApp', url: 'https://wa.me/?text=' + encodeURIComponent(`${reply.join.text} ${url}`) } } } })];
  }
  const max = reply.list ? LIMITS.listBody : reply.buttons || reply.link ? LIMITS.body : LIMITS.text, all = parts(reply.text, max), body = { text: all.at(-1) }, before = all.slice(0, -1).map(plain);
  must(body.text.trim(), 'an empty message'); must([reply.buttons, reply.list, reply.link].filter(Boolean).length <= 1, 'two kinds of controls in one message');
  const send = interactive => [...before, wrap({ type: 'interactive', interactive })];
  if (reply.file) {
    must(!reply.buttons && !reply.list && !reply.link, 'a file with buttons'); must(fileId && size(reply.file.name) <= 240, 'a file without an id or with a long name'); must(size(reply.text) <= LIMITS.body, 'a long caption');
    return [wrap({ type: 'document', document: { id: fileId, filename: reply.file.name, caption: reply.text } })];
  }
  if (reply.buttons) {
    const t = reply.buttons.map(b => b.title);
    must(t.length >= 1 && t.length <= LIMITS.buttons, 'more than 3 buttons'); must(new Set(t).size === t.length, 'two buttons with the same name');
    must(reply.buttons.every(b => b.title && size(b.title) <= LIMITS.button && size(b.id) <= LIMITS.buttonId), 'a long button name');
    return send({ type: 'button', body, action: { buttons: reply.buttons.map(({ id, title }) => ({ type: 'reply', reply: { id, title } })) } });
  }
  if (reply.list) {
    const button = reply.listTitle || 'Choose', ids = reply.list.map(x => x.id);
    must(ids.length >= 1 && ids.length <= LIMITS.rows, 'more than 10 rows'); must(new Set(ids).size === ids.length, 'two rows with the same id'); must(size(button) <= LIMITS.button, 'a long list button');
    must(reply.list.every(x => x.title && size(x.title) <= LIMITS.row && size(x.id) <= LIMITS.rowId && size(x.desc || '') <= LIMITS.desc), 'a long row');
    return send({ type: 'list', body, action: { button, sections: [{ title: button, rows: reply.list.map(({ id, title, desc }) => ({ id, title, ...(desc && { description: desc }) })) }] } });
  }
  if (reply.link) {
    must(size(reply.link.title) <= LIMITS.button, 'a long link button');
    return send({ type: 'cta_url', body, action: { name: 'cta_url', parameters: { display_text: reply.link.title, url: `${dashboardUrl}#${reply.link.token}` } } });
  }
  return all.map(plain);
}
// Shown by WhatsApp to someone opening the chat for the first time. Up to 4, each up to 80 characters, no emoji.
export const ICE_BREAKERS = ['coffee 120', 'Create a Food budget of ₹5,000', 'Split a bill', 'help'];
