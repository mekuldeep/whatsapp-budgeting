// Splitting an expense with another person, found by their email: requests, invite links, notes, and who owes whom. Like the engine, this only changes one person's own books.
// Anything meant for another person is put in state.outbox; the service delivers it, and it arrives there through receive().
import { rupees, say, btn, row, pick, commit, same, plain, cap, newest, addEntries, findBudget, saveEntry, CATEGORIES, tokens, slip, dayKey } from './engine.js';

const r2 = n => Math.round(n * 100) / 100, MAX_MEMBERS = 10, INVITES_A_DAY = 10, LOOKUPS_A_DAY = 30, NOTE = 200;
const id = () => { const a = new Uint8Array(8); globalThis.crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };
const clean = (s, n) => [...String(s || '').replace(/[*_~`\n\r]+/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, n).join('').trim();
export const familyState = () => ({ family: [], shares: [], outbox: [], seen: [], invites: [] });
const fam = s => { for (const k of ['family', 'shares', 'outbox', 'seen', 'invites']) s[k] ??= []; return s; };
const post = (s, to, type, data) => s.outbox.push({ id: id(), to, type, name: s.user.name || '', ...data });

/* ---------- people ---------- */
const RELATIONS = [['Brother', 'brother|bro|bhai|bhaiya|bhaiyya|भाई|भैया'], ['Sister', 'sister|sis|behen|behan|bahan|didi|बहन|दीदी'], ['Wife', 'wife|patni|biwi|पत्नी'], ['Husband', 'husband|hubby|pati|पति'], ['Mother', 'mother|mom|mum|mummy|mumma|maa|ammi|माँ|मां|मम्मी'], ['Father', 'father|dad|daddy|papa|pitaji|abbu|पापा|पिताजी'], ['Son', 'son|beta|बेटा|बेटे'], ['Daughter', 'daughter|beti|बेटी'], ['Friend', 'friend|dost|दोस्त'], ['Partner', 'partner']];
const words = t => String(t).toLowerCase().replace(/[’']s\b/g, '').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
export const relation = w => RELATIONS.find(([, r]) => new RegExp(`^(?:${r})$`).test(w))?.[0];
const digits = t => String(t).replace(/[०-९]/g, d => '०१२३४५६७८९'.indexOf(d));
const PHONE = /(?:\+?91[\s-]?|\b0)?([6-9]\d{4})[\s-]?(\d{5})(?!\d)/;
export const phoneIn = t => { const m = digits(t).match(PHONE); return m ? m[1] + m[2] : null; };
const MAIL = /[^\s@<>"'“”,;:()]+@[^\s@<>"'“”,;:()]+\.[^\s@<>"'“”,;:().]{2,}/;
export const mailIn = t => String(t).match(MAIL)?.[0].toLowerCase() || null;
const nameless = m => clean(m.split('@')[0], 24) || 'Someone', free = (s, n, me) => { let x = n, i = 2; while (s.family.some(f => f !== me && same(f.name, x))) x = `${n} ${i++}`; return x; };
const today = (s, now) => { const day = now.toISOString().slice(0, 10), u = s.user; if (u.inv?.day !== day) u.inv = { day, n: 0 }; return u.inv; };
const showPhone = p => `${p.slice(0, 5)} ${p.slice(5)}`;
const active = s => s.family.filter(f => f.status === 'active');
// A member is found by their name or by any word for the same relation, so "bhai" finds "Brother".
const people = (s, text) => { const w = words(text), rel = w.map(relation).filter(Boolean); return s.family.filter(f => words(f.name).every(x => w.includes(x)) || (f.rel && rel.includes(f.rel))); };
const personWords = (f, w) => words(f.name).includes(w) || (f.rel && relation(w) === f.rel);

/* ---------- reading a message ---------- */
const ADD = /(^| )(add|invite|connect|jodo|jod|joro|link|जोड़ो|जोड़ो|जोड़ें)( |$)/, GROUP = /(^| )(family|parivar|parivaar|member|members|परिवार|सदस्य)( |$)/;
const DROP_NAME = /^(add|invite|connect|jodo|jod|joro|link|my|mera|meri|mere|apne|apni|the|a|an|new|in|this|chat|to|into|family|member|members|parivar|parivaar|number|no|phone|mobile|contact|whatsapp|email|mail|id|person|someone|please|pls|with|and|is|as|his|her|name|ko|ka|ki|ke|me|mein|hai|kar|karo|do|जोड़ो|जोड़ो|मेरे|मेरा|मेरी|को|में|परिवार)$/;
function whoIs(text) { // "my brother Rahul 98564 76548" -> { rel: 'Brother', name: 'Rahul', phone }
  const phone = phoneIn(text), rest = words(digits(text).replace(PHONE, ' ')).filter(w => !DROP_NAME.test(w) && !/^\d+$/.test(w)), rel = rest.map(relation).find(Boolean) || null, own = rest.filter(w => !relation(w)).slice(0, 3).join(' ');
  return { phone, rel, name: clean(cap(own), 24) || rel };
}
const LISTING = /^(family|parivar|parivaar|members?|परिवार|सदस्य|connected|added|juda|jude|जुड़े|tell|show|give|view|check|see|list|names?|details?|status|me|my|mera|mere|meri|मेरा|मेरे|मेरी|i|have|has|we|us|you|can|could|please|pls|how|many|much|what|which|who|whom|is|are|am|do|does|the|a|of|in|with|to|from|all|any|every|people|persons?|contacts?|now|currently|hai|hain|hua|hue|kaun|kon|kitne|kaise|sab|saare|sabhi|dikhao|dikha|batao|bata|dekho|do|ki|ke|ka|mein|कौन|कितने|सभी|सब|दिखाओ|बताओ|है|हैं|में|के|की|का)$/;
const SHARE = /(^| )(share|split|divide|assign|send|bhejo|bhej|baanto|baant|baato|शेयर|बाँटो|बांटो|भेजो)( |$)/;
const DROP_ITEM = /^(share|split|divide|assign|send|bhejo|bhej|baanto|baant|baato|do|karo|kar|please|pls|the|my|our|mera|meri|mere|this|that|it|last|expense|entry|of|for|from|out|with|to|and|then|also|in|on|by|percent|per|cent|pratishat|half|aadha|equal|equally|barabar|full|poora|pura|all|whole|rs|inr|rupees|rupaye|amount|money|paise|paisa|part|ko|ke|ka|ki|se|saath|sath|a|an|me|mein|us|between|among|family|member|got|ok|okay|yes|hey|hi|now|just|i|we|want|wanna|need|can|could|you|let|lets|s|him|her|his|them|their|yeh|शेयर|बाँटो|बांटो|भेजो|को|के|का|की|से|साथ|प्रतिशत|आधा|बराबर|करो|यह|ये|रुपये|में)$/;
function splitNote(text) { // a note can follow "message:", "note:", "saying", or sit in quotes
  const m = text.match(/^(.*?)[\s,;.-]*(?:\b(?:with (?:a |the )?)?(?:message|msg|note|saying|say|likho|kehna)\b|संदेश|मैसेज)\s*[:\-–]?\s*["“”']?(.+?)["”']?\s*$/iu) || text.match(/^(.*?)[\s,;:-]*["“](.+?)["”]\s*$/u);
  return m && m[1].trim() ? { text: m[1].trim(), note: clean(m[2], NOTE) } : { text, note: null };
}
// Who it is for: the words after "to" or "with", or before "ko" or "ke saath". Small spelling mistakes are fine: "borther" is Brother.
const near = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && slip(a, b)), RELWORDS = RELATIONS.flatMap(([n, r]) => r.split('|').filter(x => x.length >= 5).map(x => [x, n]));
const relationLike = w => relation(w) || (w.length >= 5 ? RELWORDS.find(([x]) => slip(w, x))?.[1] : undefined);
const NOBODY = /^(me|you|us|my|mera|mere|all|it|this|that|send|share|split|divide|assign|account|bank|savings?|budgets?|funds?|goals?|do|buy|pay|get|see|know|add|everyone|expenses?|bills?)$/;
function target(s, w) {
  const stop = x => /^\d/.test(x) || /^(for|of|from|as|and|on|in|by|rs|rupees|send|share|split|divide|please|pls|now|today|k)$/.test(x), my = x => /^(my|the|mera|mere|meri|apne)$/.test(x);
  const find = a => { const f = s.family.filter(m => words(m.name).every(n => a.some(x => near(x, n))) || (m.rel && a.some(x => relationLike(x) === m.rel))); return { who: f, used: a.filter(x => relationLike(x) || f.some(m => words(m.name).some(n => near(x, n)))) }; };
  for (let i = w.length - 1; i >= 0; i--) {
    let a = null; if (/^(to|with)$/.test(w[i])) { a = []; for (const x of w.slice(i + 1)) { if (my(x) && !a.length) continue; if (stop(x) || a.length === 3) break; a.push(x); } }
    else if (/^(ko|को)$/.test(w[i]) || (/^(ke|के)$/.test(w[i]) && /^(saath|sath|साथ)$/.test(w[i + 1] || ''))) a = w.slice(Math.max(0, i - 3), i);
    if (!a?.length) continue; const m = find(a); if (m.who.length) return m; const rel = a.map(relationLike).find(Boolean); if (rel) return { who: [], rel, used: m.used };
    const n = /^(to|with)$/.test(w[i]) ? a : a.slice(-1); if (!stop(n[0]) && !NOBODY.test(n[0]) && !GROUP.test(n.join(' '))) return { who: [], other: clean(cap(n.join(' ')), 24), used: n };
  }
  const m = find(w); return { who: m.who, rel: w.map(relation).find(Boolean), used: m.used };
}
const GUIDED = /^(?:(?:i|we|want|wanna|to|please|can|you|lets?|s|ok|okay) )*(?:split|share|divide|baanto|baant|बाँटो|बांटो|शेयर)(?: (?:it|this|that|an?|the|my|last|expense|bill|amount|money|with|family|someone|do|karo|kar|करो|option))*$/;
function readShare(s, raw) {
  const cutNote = splitNote(raw), note = cutNote.note, mail = mailIn(cutNote.text), text = mail ? cutNote.text.replace(MAIL, ' ') : cutNote.text, phone = phoneIn(text), t = digits(text).replace(PHONE, ' ').toLowerCase().replace(/(\d),(?=\d{2,3}\b)/g, '$1'), w = words(t), j = w.join(' '); if (!SHARE.test(j) || /(^| )(pdf|statement|report|excel|csv|export)( |$)/.test(j)) return null;
  if (GUIDED.test(j)) return { guided: true, last: /(^| )(it|this|that|last)( |$)/.test(j), note, mail, who: [] };
  const has = x => new RegExp(`(^| )(${x})( |$)`).test(j), pc = t.match(/(\d{1,3}(?:\.\d+)?)\s*(?:%|percent|per cent|pratishat|प्रतिशत)/), equal = has('equal|equally|half|aadha|barabar|आधा|बराबर'), full = has('full|all|whole|poora|pura|assign'), split = has('share|split|divide|baanto|baant|baato|शेयर|बाँटो|बांटो');
  const nums = tokens(pc ? t.replace(pc[0], ' ') : t).filter(x => x.num > 0).map(x => r2(x.num)), g = target(s, w), who = phone ? s.family.filter(f => f.phone === phone) : g.who, onlyAmount = nums.length === 1 && w.every(x => /^\d/.test(x) || DROP_ITEM.test(x));
  if (!who.length && !phone && !mail && !g.rel) {
    if (!g.other && !nums.length && !pc && !equal && !GROUP.test(j) && (has('payments|transactions|expenses|kharche|summary|report|list') || (has('all|sab|saare') && has('expense|payment|kharcha')))) return null; // "share all UPI expenses" asks to see them
    if (g.other && (findBudget(s, g.other) || CATEGORIES.some(c => same(c, g.other)) || has('budgets?|funds?|goals?') || findBudget(s, (j.match(/(?:^| )from (.+?) to /) || [])[1]))) return null; // "send 500 from Food to Trip" is about budgets
    if (!(g.other && (nums.length || pc || equal || has('expense|bill|this|it'))) && !GROUP.test(j) && !(split && (pc || equal || has('expense|bill|this|it'))) && nums.length < 2 && !onlyAmount) return null;
  }
  const item = w.filter(x => !DROP_ITEM.test(x) && !g.used.includes(x) && !/^\d+(k|rs|l|lakh|cr)?$/.test(x)).join(' ');
  return { who, rel: g.rel, other: g.other, phone, mail, percent: pc ? +pc[1] : equal ? 50 : null, nums, full, split, item, note, of: / of /.test(j) };
}
const old = e => SHARE.test(words(e.item).join(' ')); // saved by mistake from a message like this one
function findItem(s, q, total) { // the newest expense with this name, spelling mistakes allowed; with a total, that amount too
  const core = a => { const b = a.filter(x => !/^(bill|expense|payment)$/.test(x)); return b.length ? b : a; }, want = core(words(q));
  return [...s.entries].reverse().find(e => { const have = core(words(e.item)); return !old(e) && (!total || e.amount === total) && (want.every(x => have.some(y => near(x, y))) || have.every(x => want.some(y => near(x, y)))); });
}

/* ---------- replies ---------- */
const later = L => btn('cancel', pick(L, 'Cancel', 'Cancel', 'रद्द करें'));
const owes = (f, L) => (f.bal > 0 ? pick(L, `owes you ${rupees(f.bal)}`, `ko aapko ${rupees(f.bal)} dene hain`, `को आपको ${rupees(f.bal)} देने हैं`) : f.bal < 0 ? pick(L, `you owe ${rupees(-f.bal)}`, `- aapko ${rupees(-f.bal)} dene hain`, `- आपको ${rupees(-f.bal)} देने हैं`) : pick(L, 'all settled', 'hisaab barabar', 'हिसाब बराबर'));
const askMail = (p, L) => { p.ask = 'mail'; const n = p.nick; return n ? pick(L, `What is ${n}'s email?`, `${n} ka email kya hai?`, `${n} का ईमेल क्या है?`) : pick(L, 'What is their email?', 'Unka email kya hai?', 'उनका ईमेल क्या है?'); };
const waits = (f, L) => (f.on === false ? pick(L, 'Invite link not used yet', 'Invite link abhi use nahi hua', 'न्योते का लिंक अभी इस्तेमाल नहीं हुआ') : pick(L, 'Request sent, not accepted yet', 'Request bheji hai, abhi accept nahi ki', 'अनुरोध भेजा है, अभी स्वीकार नहीं'));
function view(s, L) {
  if (!s.family.length) { s.pending = null; return say(pick(L, 'You are not connected with anyone yet. Split a bill with someone, and they are added here.', 'Abhi aap kisi se jude nahi hain. Kisi ke saath bill split kijiye, wo yahan jud jayenge.', 'अभी आप किसी से जुड़े नहीं हैं। किसी के साथ बिल बाँटें, वे यहाँ जुड़ जाएँगे।'), { buttons: [btn('famstart', pick(L, 'Split a bill', 'Bill split karo', 'बिल बाँटें'))] }); }
  return say(`*${pick(L, 'People you split with', 'Jinke saath aap split karte hain', 'जिनके साथ आप बाँटते हैं')} (${s.family.length})*\n\n` + s.family.map(f => `*${f.name}*${f.email ? ` (${f.email})` : f.phone ? ` (${showPhone(f.phone)})` : ''}\n${f.status === 'active' ? `${pick(L, 'Connected', 'Juda hua', 'जुड़े हुए')}, ${f.bal > 0 ? pick(L, `owes you ${rupees(f.bal)}`, `aapko ${rupees(f.bal)} dene hain`, `आपको ${rupees(f.bal)} देने हैं`) : f.bal < 0 ? pick(L, `you owe ${rupees(-f.bal)}`, `aap par ${rupees(-f.bal)} baaki`, `आप पर ${rupees(-f.bal)} बाकी`) : owes(f, L)}` : waits(f, L)}`).join('\n\n') + '\n\n' + pick(L, `To remove someone, type "remove ${s.family[0].name}".`, `Hatane ke liye likhiye "${s.family[0].name} ko hatao".`, `हटाने के लिए लिखें "${s.family[0].name} को हटाओ"।`), { buttons: [btn('famstart', pick(L, 'Split a bill', 'Bill split karo', 'बिल बाँटें')), btn('famadd', pick(L, 'Add someone', 'Kisi ko jodo', 'किसी को जोड़ें'))] });
}
const askName = (p, L) => { p.ask = 'me'; return say(pick(L, 'What is your name? They will see it with your request.', 'Aapka naam kya hai? Unhe request ke saath dikhega.', 'आपका नाम क्या है? उन्हें अनुरोध के साथ दिखेगा।'), { buttons: [later(L)] }); };
// An email was typed. Someone already connected is used at once. For anyone else the service looks up whether the email has an account, and calls found().
function seek(s, mail, nick, rel, now, L) {
  const p = s.pending, one = r => ({ replies: [r] }), had = s.family.find(f => f.email === mail); if (nick) { p.nick = nick; p.rel = rel || null; } p.unknown = null;
  if (mail === s.user.email) { p.ask = 'mail'; return one(say(pick(L, 'That is your own email. Type the email of the other person.', 'Ye to aapka apna email hai. Doosre vyakti ka email likhiye.', 'यह तो आपका अपना ईमेल है। दूसरे व्यक्ति का ईमेल लिखें।'), { buttons: [later(L)] })); }
  if (had) { p.with = had.id; p.ask = null; return one(next(s, now, L)); }
  const d = today(s, now); if ((d.look = (d.look || 0) + 1) > LOOKUPS_A_DAY) { s.pending = null; return one(say(pick(L, 'You have checked many emails today. Please try again tomorrow.', 'Aaj bahut saare email check ho gaye. Kal dobara koshish kijiye.', 'आज बहुत सारे ईमेल जाँचे गए। कल दोबारा कोशिश करें।'))); }
  Object.assign(p, { email: mail, with: null, ask: null, on: null }); return { replies: [], find: mail };
}
export function found(s, mail, account, now) { // account: whose email it is, or null when it is not on Hisaab
  fam(s); const p = s.pending; if (!/^fam_(add|share)$/.test(p?.type || '') || p.email !== mail) return [];
  const f = account && s.family.find(x => x.account === account && x.status === 'active'); if (f) { p.with = f.id; p.email = null; } p.on = !!account; return [next(s, now, s.lang)];
}
const next = (s, now, L) => (s.pending.type === 'fam_add' ? addStep(s, now, L) : shareStep(s, L));
function addStep(s, now, L) { // adding someone without a bill
  const p = s.pending, f = s.family.find(x => x.id === p.with), drop = r => { s.pending = null; return r; };
  if (f?.status === 'active') return drop(say(pick(L, `You are already connected with ${f.name}.`, `Aap ${f.name} se pehle se jude hain.`, `आप ${f.name} से पहले से जुड़े हैं।`)));
  if (f) return drop(f.on === false ? linkReply(s, f, null, L) : say(`${f.name}: ${waits(f, L)}.`));
  if (!p.email) return say(askMail(p, L), { buttons: [later(L)] });
  if (!s.user.name) return askName(p, L);
  if (!p.on) { const c = connect(s, p, null, now, L); return drop(c.f ? linkReply(s, c.f, null, L) : c); } // nothing is sent to anyone, so there is nothing to confirm
  p.ask = 'ok'; const n = p.nick || p.email;
  return say(pick(L, `*${n}* is on Hisaab. Send a request to connect?\nOnce they accept, you can split bills with each other.`, `*${n}* Hisaab par hain. Judne ki request bhejein?\nAccept karne par aap ek doosre ke saath bill split kar sakte hain.`, `*${n}* हिसाब पर हैं। जुड़ने का अनुरोध भेजें?\nस्वीकार करने पर आप एक दूसरे के साथ बिल बाँट सकते हैं।`), { buttons: [btn('faminv', pick(L, 'Send request', 'Request bhejo', 'अनुरोध भेजें')), later(L)] });
}
// Adds the person as "invited" and leaves a request for them. It waits under their email, and under the code in the link, until they join. -> { f } or a reply saying why not
function connect(s, p, split, now, L) {
  if (s.family.length >= MAX_MEMBERS) return say(pick(L, `You can connect with up to ${MAX_MEMBERS} people. Remove someone first.`, `Zyada se zyada ${MAX_MEMBERS} log jud sakte hain. Pehle kisi ko hataiye.`, `ज़्यादा से ज़्यादा ${MAX_MEMBERS} लोग जुड़ सकते हैं। पहले किसी को हटाएँ।`));
  const d = today(s, now); if (d.n >= INVITES_A_DAY) return say(pick(L, `You have invited ${INVITES_A_DAY} people today. Please try again tomorrow.`, `Aaj ${INVITES_A_DAY} log invite ho gaye. Kal dobara koshish kijiye.`, `आज ${INVITES_A_DAY} लोगों को न्योता दिया। कल दोबारा कोशिश करें।`)); d.n++;
  const f = { id: id(), email: p.email, bal: 0, name: free(s, p.nick || nameless(p.email)), rel: p.rel || null, auto: !p.nick, status: 'invited', code: id(), on: p.on }; s.family.push(f);
  post(s, { email: f.email }, 'invite', { code: f.code, ...(split && { split }) }); return { f };
}
const linkReply = (s, f, split, L) => say(pick(L, `*${f.name}* is not on Hisaab yet. Share this link to invite them:`, `*${f.name}* abhi Hisaab par nahi hain. Unhe invite karne ke liye ye link share kijiye:`, `*${f.name}* अभी हिसाब पर नहीं हैं। उन्हें न्योता देने के लिए यह लिंक साझा करें:`) + '\n{link}' + (split ? `\n\n${split}\n\n` + pick(L, 'They will get this split when they join and accept.', 'Jud kar accept karne par ye split unhe mil jayega.', 'जुड़कर स्वीकार करने पर यह हिस्सा उन्हें मिल जाएगा।') : ''),
  { join: { code: f.code, text: split ? pick(L, `${s.user.name} wants to split a bill with you on Hisaab. Join here:`, `${s.user.name} Hisaab par aapke saath bill split karna chahte hain. Yahan judiye:`, `${s.user.name} हिसाब पर आपके साथ बिल बाँटना चाहते हैं। यहाँ जुड़ें:`) : pick(L, `${s.user.name} invited you to Hisaab. Join here:`, `${s.user.name} ne aapko Hisaab par bulaya hai. Yahan judiye:`, `${s.user.name} ने आपको हिसाब पर बुलाया है। यहाँ जुड़ें:`) } });
const cur = (s, p) => s.entries.find(x => x.id === p.entry) || p.fresh || null;
function request(s, now, L) {
  const c = connect(s, s.pending, null, now, L); s.pending = null;
  return c.f ? say(pick(L, `Request sent to *${c.f.name}*. I will tell you when they accept.`, `*${c.f.name}* ko request bhej di. Accept karte hi bata dunga.`, `*${c.f.name}* को अनुरोध भेज दिया। स्वीकार करते ही बता दूँगा।`)) : c;
}
function pickMember(s, L) { // who it is with: someone from the list, or a new email
  const p = s.pending, n = p.unknown || p.nick, mine = n && s.user.name && same(n, s.user.name); if (p.unknown && !mine) p.nick = p.unknown;
  const head = mine ? pick(L, `*${n}* is your own name. `, `*${n}* to aapka naam hai. `, `*${n}* तो आपका नाम है। `) : n ? pick(L, `*${n}* is not connected with you yet. `, `*${n}* abhi aapse jude nahi hain. `, `*${n}* अभी आपसे जुड़े नहीं हैं। `) : ''; p.unknown = null; p.ask = 'mail';
  if (!s.family.length) return say(n && !mine ? head + askMail(p, L) : head + pick(L, 'Who do you want to split it with? Type their email.', 'Kiske saath split karna hai? Unka email likhiye.', 'किसके साथ बाँटना है? उनका ईमेल लिखें।'), { buttons: [later(L)] });
  return say(head + (n && !mine ? pick(L, 'Type their email, or choose someone.', 'Unka email likhiye, ya kisi ko chuniye.', 'उनका ईमेल लिखें, या किसी को चुनें।') : pick(L, 'Who do you want to split it with? Choose someone, or type an email.', 'Kiske saath split karna hai? Kisi ko chuniye, ya email likhiye.', 'किसके साथ बाँटना है? किसी को चुनें, या ईमेल लिखें।')),
    { listTitle: pick(L, 'Choose person', 'Vyakti chuniye', 'व्यक्ति चुनें'), list: [...s.family.slice(0, 9).map(f => row('fampick:' + f.id, f.name, f.status === 'active' ? owes(f, L) : waits(f, L))), row('fammail', pick(L, '+ Someone new', '+ Koi naya', '+ कोई नया'))] });
}
function pickExpense(s, L) {
  const p = s.pending, list = [...s.entries].reverse().filter(e => !old(e) && (!p.amount || e.amount >= p.amount)).slice(0, 9); p.ask = 'exp';
  if (!list.length) { p.ask = 'new'; return say((p.amount ? pick(L, `Which expense is this ${rupees(p.amount)} for? `, `Ye ${rupees(p.amount)} kis kharche ka hai? `, `यह ${rupees(p.amount)} किस खर्च का है? `) : '') + pick(L, 'Type its name and total, such as "electricity bill 8000".', 'Naam aur total likhiye, jaise "bijli bill 8000".', 'नाम और कुल रकम लिखें, जैसे "बिजली बिल 8000"।'), { buttons: [later(L)] }); }
  return say(p.amount ? pick(L, `Which expense is this ${rupees(p.amount)} for?`, `Ye ${rupees(p.amount)} kis kharche ka hai?`, `यह ${rupees(p.amount)} किस खर्च का है?`) : pick(L, 'Which expense do you want to split?', 'Kaunsa kharcha baantna hai?', 'कौन सा खर्च बाँटना है?'),
    { listTitle: pick(L, 'Choose expense', 'Kharcha chuniye', 'खर्च चुनें'), list: [...list.map(e => row('famexp:' + e.id, cap(e.item), `${rupees(e.amount)} · ${e.cat}`)), row('famnew', pick(L, '+ New expense', '+ Naya kharcha', '+ नया खर्च'))] });
}
const askTotal = (s, L) => { const p = s.pending; p.ask = 'total'; return say(pick(L, `I can't find an expense called ${p.item}. What was the total?`, `${p.item} naam ka kharcha nahi mila. Total kitna tha?`, `${p.item} नाम का खर्च नहीं मिला। कुल कितना था?`), { buttons: [btn('famother', pick(L, 'Another expense', 'Doosra kharcha', 'दूसरा खर्च')), later(L)] }); };
const parts = (e, amount, f, L) => `*${cap(e.item)}: ${rupees(e.amount)}*\n${pick(L, 'Your part', 'Aapka hissa', 'आपका हिस्सा')}: ${rupees(r2(e.amount - amount))}\n${pick(L, `${f.name}'s part`, `${f.name} ka hissa`, `${f.name} का हिस्सा`)}: *${rupees(amount)}*`;
function shareStep(s, L) { // asks only for what is missing: which expense, with whom, how much. Nothing is saved or sent before the last yes.
  const p = s.pending, e = cur(s, p), f = s.family.find(x => x.id === p.with), who = f || (p.email && { name: p.nick || p.email }); p.ask = null;
  if (!who && p.unknown) return pickMember(s, L);
  if (!e) return p.item ? askTotal(s, L) : pickExpense(s, L);
  if (!who) return pickMember(s, L);
  if (p.percent) p.amount = r2(e.amount * p.percent / 100);
  if (!(p.amount > 0) || p.amount > e.amount) { const over = p.amount > e.amount; p.amount = p.percent = null; return say((over ? pick(L, `${cap(e.item)} is only ${rupees(e.amount)}. `, `${cap(e.item)} sirf ${rupees(e.amount)} ka hai. `, `${e.item} सिर्फ़ ${rupees(e.amount)} का है। `) : `*${cap(e.item)}: ${rupees(e.amount)}*\n`) + pick(L, `How much is ${who.name}'s part? Tap Half, or type an amount such as ${Math.max(1, Math.round(e.amount / 4))} or 30%.`, `${who.name} ka hissa kitna hai? Aadha dabaiye, ya amount likhiye jaise ${Math.max(1, Math.round(e.amount / 4))} ya 30%.`, `${who.name} का हिस्सा कितना है? आधा दबाएँ, या रकम लिखें जैसे ${Math.max(1, Math.round(e.amount / 4))} या 30%।`), { buttons: [btn('famhalf', pick(L, 'Half', 'Aadha', 'आधा')), btn('famfull', pick(L, 'Full amount', 'Poora', 'पूरा')), later(L)] }); }
  if (f?.status !== 'active' && !s.user.name) return askName(p, L);
  const on = f ? f.on !== false : p.on, [tail, yes] = f?.status === 'active' ? [pick(L, `Send this to ${f.name}?`, `${f.name} ko bhejein?`, `${f.name} को भेजें?`), pick(L, 'Yes, send', 'Haan, bhejo', 'हाँ, भेजें')]
    : !on ? [pick(L, `${who.name} is not on Hisaab yet. Get a link to invite them?`, `${who.name} abhi Hisaab par nahi hain. Invite link banayein?`, `${who.name} अभी हिसाब पर नहीं हैं। न्योते का लिंक बनाएँ?`), pick(L, 'Get invite link', 'Invite link banao', 'लिंक बनाएँ')]
      : f ? [pick(L, `${f.name} has not accepted your request yet. Send this when they do?`, `${f.name} ne abhi request accept nahi ki. Accept karne par bhej doon?`, `${f.name} ने अभी अनुरोध स्वीकार नहीं किया। करने पर भेज दूँ?`), pick(L, 'Yes, send', 'Haan, bhejo', 'हाँ, भेजें')]
        : [pick(L, `${who.name} is on Hisaab, but you are not connected yet. Send them a request with this split?`, `${who.name} Hisaab par hain, par aap abhi jude nahi hain. Is split ke saath request bhejein?`, `${who.name} हिसाब पर हैं, पर आप अभी जुड़े नहीं हैं। इस हिस्से के साथ अनुरोध भेजें?`), pick(L, 'Send request', 'Request bhejo', 'अनुरोध भेजें')];
  return say(parts(e, p.amount, who, L) + (p.note ? `\n${pick(L, 'Message', 'Message', 'संदेश')}: “${p.note}”` : '') + (p.fresh ? '\n' + pick(L, 'This is saved as a new expense too.', 'Ye naya kharcha bhi save hoga.', 'यह नया खर्च भी सेव होगा।') : '') + '\n\n' + tail,
    { buttons: [btn('famyes', yes), ...(p.guessed ? [btn('famother', pick(L, 'Another expense', 'Doosra kharcha', 'दूसरा खर्च'))] : []), btn('famnote', p.note ? pick(L, 'Change message', 'Message badlo', 'संदेश बदलें') : pick(L, 'Add a message', 'Message jodo', 'संदेश जोड़ें')), ...(p.guessed ? [] : [later(L)])] });
}
function share(s, now, L) { // the last yes
  const p = s.pending; let f = s.family.find(x => x.id === p.with), e = cur(s, p); s.pending = null; if (!e || (!f && !p.email) || !(p.amount > 0) || p.amount > e.amount) return null;
  const isNew = !f; if (isNew) { const c = connect(s, p, { item: e.item, amount: p.amount, total: e.amount }, now, L); if (!c.f) return c; f = c.f; }
  if (e === p.fresh) { addEntries(s, [{ item: e.item, amount: e.amount, cat: e.cat, day: e.day }], now, L); s.pending = null; e = newest(s); }
  const text = parts(e, p.amount, f, L);
  if (f.status !== 'active') { // the bill stays whole until they accept
    f.wait = [...(f.wait || []), { entry: e.id, amount: p.amount, note: p.note || '' }].slice(-10); if (f.on === false) return linkReply(s, f, text, L);
    return say((isNew ? pick(L, `Request sent to *${f.name}*.`, `*${f.name}* ko request bhej di.`, `*${f.name}* को अनुरोध भेज दिया।`) : pick(L, `Saved for *${f.name}*.`, `*${f.name}* ke liye rakh liya.`, `*${f.name}* के लिए रख लिया।`)) + `\n\n${text}\n\n` + pick(L, 'The split goes through when they accept. I will tell you.', 'Accept karte hi split ho jayega. Main bata dunga.', 'स्वीकार करते ही हिस्सा भेज दूँगा और आपको बता दूँगा।'));
  }
  sendShare(s, f, e, p.amount, p.note);
  return say(pick(L, `Sent to ${f.name}.`, `${f.name} ko bhej diya.`, `${f.name} को भेज दिया।`) + `\n\n${text}\n\n` + pick(L, `${f.name} ${owes(f, L)} in total.`, `Kul: ${f.name} ${owes(f, L)}.`, `कुल: ${f.name} ${owes(f, L)}।`), { buttons: [btn('undo', pick(L, 'Undo', 'Undo', 'वापस लें'))] });
}
function sendShare(s, f, e, amount, note) {
  const left = r2(e.amount - amount), x = { id: id(), dir: 'out', with: f.id, who: f.name, entry: e.id, was: { ...e }, amount, item: e.item, note: note || '' };
  commit(s, 'share', [['entries', left > 0 ? { ...e, amount: left } : null, e.id]]); s.undo.at(-1).share = x.id;
  s.shares.push(x); if (s.shares.length > 200) s.shares.shift(); f.bal = r2(f.bal + amount);
  post(s, { account: f.account }, 'share', { share: x.id, item: e.item, cat: e.cat, day: e.day, amount, total: e.amount, note: x.note });
}
function release(s, f, L) { // they are connected now, so the splits that waited for them go out
  const open = s.pending, out = []; for (const w of f.wait || []) {
    const e = s.entries.find(x => x.id === w.entry); if (e && w.amount <= e.amount) { sendShare(s, f, e, w.amount, w.note); out.push(pick(L, `Your split of *${rupees(w.amount)}* for ${e.item} is sent.`, `${e.item} ka *${rupees(w.amount)}* ka split bhej diya.`, `${e.item} का *${rupees(w.amount)}* का हिस्सा भेज दिया।`)); }
    else out.push(pick(L, `One split of ${rupees(w.amount)} was not sent, because that expense was changed or deleted.`, `${rupees(w.amount)} ka ek split nahi bheja, kyunki wo kharcha badal gaya ya delete ho gaya.`, `${rupees(w.amount)} का एक हिस्सा नहीं भेजा, क्योंकि वह खर्च बदल गया या हट गया।`));
  }
  delete f.wait; s.pending = open; if (out.length) out.push(`${f.name}: ${owes(f, L)}.`); return out;
}
// Who an expense was split with, to show next to it: " (to Rahul)" when it is this person's part of Rahul's bill, " (split with Priya)" on their own bill.
export function splitWith(s, e, L = 'en') {
  const on = (s.shares || []).filter(x => x.entry === e.id && !x.off), names = d => [...new Set(on.filter(x => x.dir === d).map(x => s.family.find(f => f.id === x.with)?.name || x.who).filter(Boolean))].join(', '), to = names('in'), out = names('out');
  return to ? pick(L, ` (to ${to})`, ` (${to} ko)`, ` (${to} को)`) : out ? pick(L, ` (split with ${out})`, ` (${out} ke saath split)`, ` (${out} के साथ बाँटा)`) : '';
}
// The books on both sides go back to how they were before one share.
function giveBack(s, x) {
  const f = s.family.find(m => m.id === x.with), e = s.entries.find(y => y.id === x.entry);
  if (e) commit(s, 'edit', [['entries', { ...e, amount: r2(e.amount + x.amount) }, e.id]]); else commit(s, 'edit', [['entries', { ...x.was, amount: x.amount }, x.was.id]]);
  if (f) f.bal = r2(f.bal - x.amount); x.off = true;
}
export function undone(s, step) { // called after an undo, when that step was a share
  fam(s); const x = s.shares.find(y => y.id === (step.share || step.got)); if (!x || x.off) return; const f = s.family.find(m => m.id === x.with); x.off = true; if (!f) return;
  f.bal = r2(f.bal + (step.share ? -x.amount : x.amount)); post(s, { account: f.account }, step.share ? 'unshare' : 'refuse', { share: x.id });
}
function settleAsk(s, f, amount, mine, L) { // mine: I paid them; otherwise they paid me
  const due = mine ? -f.bal : f.bal; if (due <= 0) return say(mine ? pick(L, `You do not owe ${f.name} anything.`, `Aapko ${f.name} ko kuch nahi dena hai.`, `आपको ${f.name} को कुछ नहीं देना है।`) : pick(L, `${f.name} does not owe you anything.`, `${f.name} ko aapko kuch nahi dena hai.`, `${f.name} को आपको कुछ नहीं देना है।`));
  const x = Math.min(amount || due, due);
  if (mine) { post(s, { account: f.account }, 'claim', { amount: x }); return say(pick(L, `I asked ${f.name} to confirm your payment of *${rupees(x)}*.`, `${f.name} se *${rupees(x)}* ki payment confirm karne ko kaha hai.`, `${f.name} से *${rupees(x)}* के भुगतान की पुष्टि करने को कहा है।`)); }
  return settle(s, f, x, L);
}
function settle(s, f, x, L) {
  f.bal = r2(f.bal - x); post(s, { account: f.account }, 'settled', { amount: x });
  return say(pick(L, `Noted. ${f.name} paid you back *${rupees(x)}*.\n${f.name}: ${owes(f, L)}.`, `Likh liya. ${f.name} ne *${rupees(x)}* lauta diye.\n${f.name}: ${owes(f, L)}.`, `लिख लिया। ${f.name} ने *${rupees(x)}* लौटा दिए।\n${f.name}: ${owes(f, L)}।`));
}
function leave(s, f, L) { s.family = s.family.filter(x => x !== f); if (f.account) post(s, { account: f.account }, 'left', {}); return say(pick(L, `${f.name} is removed. Your saved expenses are still there.`, `${f.name} ko hata diya. Purane kharche rahenge.`, `${f.name} को हटा दिया। पुराने खर्च रहेंगे।`)); }
const gone = L => say(pick(L, 'That choice is no longer active.', 'Ye option ab active nahi hai.', 'यह विकल्प अब सक्रिय नहीं है।'));

/* ---------- typed messages: returns a reply, or null when the message is not about family ---------- */
export function familyText(s, text, now, L) {
  fam(s); const p = s.pending, one = r => ({ replies: [r] }), w = words(digits(text)), t = w.join(' ');
  if (/^fam_/.test(p?.type || '')) {
    if (/^(cancel|stop|no|nahi|rehne do|leave it|not now|रद्द|नहीं)$/.test(t)) { s.pending = null; return one(say(pick(L, 'Okay, cancelled.', 'Theek hai, cancel kar diya.', 'ठीक है, रद्द कर दिया।'))); }
    const yes = /^(yes|yes please|haan|ha|ok|okay|sure|send|send it|send request|share|confirm|theek hai|हाँ|हां|ठीक है)$/.test(t);
    if (p.ask === 'me' && w.length <= 3 && /\p{L}/u.test(text) && !/[\d@]/.test(t + text)) { s.user.name = clean(cap(text.replace(/^(?:my name is|i am|i'm|mera naam|मेरा नाम) /i, '').replace(/ (?:hai|है)$/i, '')), 24); p.ask = null; return one(next(s, now, L)); }
    const typed = p.ask !== 'note' && /^fam_(add|share)$/.test(p.type) && w.length <= 12 && mailIn(text), left = typed ? whoIs(text.replace(MAIL, ' ')) : null;
    if (typed) return seek(s, typed, left.name, left.rel, now, L);
    if (p.ask === 'mail' && (/@/.test(text) || (phoneIn(text) && w.length <= 6))) return one(say(/@/.test(text) ? pick(L, 'That email does not look right. Type it like name@gmail.com.', 'Ye email sahi nahi lag raha. Aise likhiye: name@gmail.com', 'यह ईमेल सही नहीं लग रहा। ऐसे लिखें: name@gmail.com') : pick(L, 'I need their email, not their number. Type it like name@gmail.com.', 'Mujhe number nahi, email chahiye. Aise likhiye: name@gmail.com', 'मुझे नंबर नहीं, ईमेल चाहिए। ऐसे लिखें: name@gmail.com'), { buttons: [later(L)] }));
    if (p.type === 'fam_add') {
      if (p.ask === 'ok' && yes) return one(request(s, now, L));
      if (p.ask === 'mail' && !/\d/.test(t) && w.length <= 3) { const x = whoIs(text); if (x.name) { p.nick = x.name; p.rel = x.rel; return one(addStep(s, now, L)); } }
    }
    if (p.type === 'fam_share') {
      if (p.ask === 'note') { p.ask = null; p.note = clean(text, NOTE); return one(shareStep(s, L)); }
      if (yes && (p.with || p.email) && p.amount && !p.ask) return one(share(s, now, L) || gone(L));
      const pc = digits(text).match(/^\D{0,12}(\d{1,3}(?:\.\d+)?)\s*(?:%|percent|प्रतिशत)\D{0,12}$/i), am = digits(text).replace(/,/g, '').match(/^(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)\s*(?:rs|rupees|rupaye)?$/i);
      if ((pc || (am && !p.ask) || /^(half|aadha|equal|equally|आधा)$/.test(t)) && cur(s, p)) { p.percent = pc ? Math.min(100, +pc[1]) : am ? null : 50; p.amount = am ? r2(+am[1]) : null; return one(shareStep(s, L)); }
      if (['exp', 'new', 'total'].includes(p.ask) && !SHARE.test(t)) {
        const nums = tokens(text).filter(x => x.num > 0).map(x => r2(x.num)), item = w.filter(x => !/^\d/.test(x) && !DROP_ITEM.test(x)).join(' '), total = nums.length === 1 && nums[0] <= 1e8 ? nums[0] : null, name = item || (p.ask === 'total' ? p.item : '');
        const e = !total && item && p.ask !== 'total' && findItem(s, item); if (e) { p.entry = e.id; return one(shareStep(s, L)); }
        if (total && name && w.length <= 8) { p.fresh = fresh(s, name, total, now); return one(shareStep(s, L)); }
        if (item && !nums.length && w.length <= 5 && p.ask !== 'total') { p.item = item; return one(askTotal(s, L)); }
      }
      const who = people(s, text); if (who.length === 1 && w.length <= 3) { p.with = who[0].id; p.email = p.unknown = null; return one(shareStep(s, L)); }
    }
    if (p.type === 'fam_reply') { const f = s.family.find(x => x.id === p.with); s.pending = null; if (!f) return one(gone(L)); post(s, { account: f.account }, 'note', { note: clean(text, NOTE) }); return one(say(pick(L, `Sent to ${f.name}.`, `${f.name} ko bhej diya.`, `${f.name} को भेज दिया।`))); }
    if (p.type === 'fam_remove' && yes) { const f = s.family.find(x => x.id === p.with); s.pending = null; return one(f ? leave(s, f, L) : gone(L)); }
  }
  const phone = phoneIn(text), who = people(s, text), f = who[0];
  const mail = mailIn(text);
  if (ADD.test(t) && w.length <= 14 && !SHARE.test(t) && (mail || phone || GROUP.test(t) || /(^| )(someone|somebody|person|people|contact|kisi)( |$)/.test(t) && !/\d/.test(t) || (w.some(relation) && !/\d/.test(t)))) { const x = whoIs(text.replace(MAIL, ' ')); s.pending = { type: 'fam_add', nick: x.name, rel: x.rel }; return mail ? seek(s, mail, x.name, x.rel, now, L) : one(addStep(s, now, L)); }
  if (!/\d/.test(t) && (GROUP.test(t) || /(^| )(connected|added|juda|jude|जुड़े)( |$)/.test(t)) && w.length <= 12 && w.every(x => LISTING.test(x))) return one(view(s, L)); // "tell me all connected family member", "all members"
  if (f && /(^| )(remove|delete|hatao|hata|हटाओ|हटा)( |$)/.test(t) && w.length <= 7) { // says in plain words what will happen
    s.pending = { type: 'fam_remove', with: f.id }; const due = rupees(Math.abs(f.bal));
    return one(say(pick(L, `Do you want to remove *${f.name}*?`, `Kya *${f.name}* ko hatana hai?`, `क्या *${f.name}* को हटाना है?`) + '\n' + (f.bal > 0 ? pick(L, `${f.name} still owes you ${due}. That record will be deleted.`, `${f.name} se abhi ${due} lene hain. Ye record mit jayega.`, `${f.name} से अभी ${due} लेने हैं। यह रिकॉर्ड मिट जाएगा।`) : f.bal < 0 ? pick(L, `You still owe ${f.name} ${due}. That record will be deleted.`, `Aapko ${f.name} ko abhi ${due} dene hain. Ye record mit jayega.`, `आपको ${f.name} को अभी ${due} देने हैं। यह रिकॉर्ड मिट जाएगा।`) : pick(L, 'You can add them again later.', 'Baad me dobara jod sakte hain.', 'बाद में दोबारा जोड़ सकते हैं।')),
      { buttons: [btn('famrm', pick(L, 'Yes, remove', 'Haan, hatao', 'हाँ, हटाएँ')), btn('cancel', pick(L, 'No, keep', 'Nahi, rehne do', 'नहीं, रहने दें'))] }));
  }
  if (f && /^(un)?mute /.test(t)) { f.mute = !/^un/.test(t); return one(say(f.mute ? pick(L, `Messages from ${f.name} are off. Shared expenses still arrive.`, `${f.name} ke message band. Shared kharche aate rahenge.`, `${f.name} के संदेश बंद। साझा खर्च आते रहेंगे।`) : pick(L, `Messages from ${f.name} are on.`, `${f.name} ke message chalu.`, `${f.name} के संदेश चालू।`))); }
  const am = digits(text).replace(/,/g, '').match(/\d+(?:\.\d+)?/), amount = am && !phone ? r2(+am[0]) : null;
  if (f?.status === 'active' && w.length <= 9) {
    if (/(^| )(paid|returned|gave|sent) (me|back)( |$)/.test(t) && !/^i /.test(t) && !/^(paid|returned|gave|sent) /.test(t) || /(ne|ने) .*(lauta|wapas|vapas|लौटा|वापस)/.test(t) && !/^(maine|मैंने)/.test(t)) return one(settleAsk(s, f, amount, false, L));
    if (/^(i |maine |मैंने )?.*(paid|returned|gave|sent|lauta|wapas|vapas|लौटा|वापस)/.test(t) && /(back|lauta|wapas|vapas|settled|लौटा|वापस)/.test(t)) return one(settleAsk(s, f, amount, true, L));
  }
  if (s.family.length && (/(^| )(owe|owes|udhaar|udhar|lena|dena|उधार)( |$)/.test(t) || /^(balance|settle|settlement) .*(with|family)/.test(t)) && !amount && w.length <= 10) {
    const list = f ? [f] : s.family.filter(x => x.status === 'active' && x.bal), me = f?.status === 'active';
    if (!list.length) return one(say(pick(L, 'Nobody owes anything. All settled.', 'Kisi ka kuch baaki nahi. Hisaab barabar.', 'किसी का कुछ बाकी नहीं। हिसाब बराबर।')));
    return one(say(list.map(x => `${x.name}: ${owes(x, L)}`).join('\n'), me && f.bal ? { buttons: [f.bal > 0 ? btn('famset~' + f.id, pick(L, 'They paid me back', 'Paise mil gaye', 'पैसे मिल गए')) : btn('famclaim~' + f.id, pick(L, 'I paid them back', 'Maine de diye', 'मैंने दे दिए'))] } : undefined));
  }
  const x = readShare(s, text); if (!x) return null;
  const q = s.pending = { type: 'fam_share', with: x.who.length === 1 ? x.who[0].id : null, unknown: x.who.length || x.mail ? null : x.other || x.rel || null, nick: x.other || x.rel || null, rel: x.rel || null, note: x.note }, go = () => (x.mail ? seek(s, x.mail, null, null, now, L) : one(shareStep(s, L)));
  if (x.guided) { if (x.last) q.entry = newest(s)?.id; return go(); }
  let [a, b] = [Math.max(...x.nums, 0) || null, x.nums.length > 1 ? Math.min(...x.nums) : null], total = null, part = null; const e = x.item ? findItem(s, x.item) : null, last = newest({ ...s, entries: s.entries.filter(y => !old(y)) });
  if (x.nums.length > 1) { total = a; part = b; } else if (a && x.percent) total = a; // two amounts: the bigger is the bill, the smaller is their part
  else if (a && x.item) { if (e && a < e.amount) part = a; else if ((e && a === e.amount) || (x.split && !x.of)) total = a; else part = a; } else part = a;
  if (x.item) { const hit = total ? findItem(s, x.item, total) : e; if (hit) q.entry = hit.id; else if (total) q.fresh = fresh(s, x.item, total, now); else q.item = x.item; }
  else if (total) { const hit = [...s.entries].reverse().find(y => y.amount === total && !old(y)); if (hit) { q.entry = hit.id; q.guessed = true; } }
  else if (last && (!part || part <= last.amount)) { q.entry = last.id; q.guessed = true; }
  q.percent = x.percent > 100 ? null : x.percent ?? (part ? null : x.full ? 100 : x.split || total ? 50 : null); q.amount = part;
  return go();
}
const fresh = (s, item, amount, now) => ({ item, amount: r2(amount), cat: findBudget(s, item)?.name || CATEGORIES.find(c => same(c, item)) || guess(s, item), day: dayKey(now) });
let guess = () => 'Other'; export const useGuess = f => { guess = f; };

/* ---------- buttons ---------- */
export function familyAction(s, k, v, ref, now, L) {
  fam(s); const p = s.pending, one = r => ({ replies: [r] }), live = !ref || String(p?.n) === ref, byRef = s.family.find(f => f.id === ref);
  if (k === 'famadd') { s.pending = { type: 'fam_add' }; return one(addStep(s, now, L)); }
  if (k === 'famstart') { s.pending = { type: 'fam_share' }; return one(shareStep(s, L)); }
  if (k === 'faminv') return one(p?.type === 'fam_add' && p.email && p.on && live ? request(s, now, L) : gone(L));
  if (k === 'famsplit') { const e = s.entries.find(x => x.id === ref); if (!e) return one(gone(L)); s.pending = { type: 'fam_share', entry: e.id }; return one(shareStep(s, L)); }
  if (['famyes', 'famnote', 'famhalf', 'famfull', 'fampick', 'famexp', 'famnew', 'famother', 'fammail'].includes(k)) {
    if (p?.type !== 'fam_share' || !live) return one(gone(L));
    if (k === 'famyes') return one(share(s, now, L) || gone(L)); if (k === 'famfull') p.percent = 100;
    if (k === 'famexp') p.entry = v; if (k === 'famother') { if (p.percent) p.amount = null; Object.assign(p, { entry: null, fresh: null, item: null, guessed: false }); }
    if (k === 'famnew') { p.ask = 'new'; return one(say(pick(L, 'Type its name and total, such as "electricity bill 8000".', 'Naam aur total likhiye, jaise "bijli bill 8000".', 'नाम और कुल रकम लिखें, जैसे "बिजली बिल 8000"।'), { buttons: [later(L)] })); } if (k === 'famhalf') p.percent = 50; if (k === 'fampick') { p.with = v; p.email = p.unknown = null; }
    if (k === 'fammail') { p.nick = null; return one(say(askMail(p, L), { buttons: [later(L)] })); }
    if (k === 'famnote') { p.ask = 'note'; return one(say(pick(L, `Type your message, up to ${NOTE} characters.`, `Apna message likhiye, ${NOTE} akshar tak.`, `अपना संदेश लिखें, ${NOTE} अक्षर तक।`), { buttons: [later(L)] })); }
    return one(shareStep(s, L));
  }
  if (k === 'famrm') { const f = p?.type === 'fam_remove' && live && s.family.find(x => x.id === p.with); s.pending = null; return one(f ? leave(s, f, L) : gone(L)); }
  if (k === 'famacc' || k === 'famdec') {
    const i = s.invites.find(x => x.code === ref); if (!i) return one(gone(L)); s.invites = s.invites.filter(x => x !== i); post(s, { account: i.account }, k === 'famacc' ? 'accepted' : 'declined', { code: i.code });
    if (k === 'famdec') return one(say(pick(L, `Okay, declined. ${i.name} cannot share anything with you.`, `Theek hai, mana kar diya. ${i.name} aapse kuch share nahi kar sakte.`, `ठीक है, मना कर दिया। ${i.name} आपसे कुछ साझा नहीं कर सकते।`)));
    let f = s.family.find(x => x.account === i.account || (i.email && x.email === i.email)); if (!f) s.family.push(f = { id: id(), bal: 0, name: free(s, i.name) }); Object.assign(f, { phone: i.phone, email: i.email || f.email, account: i.account, status: 'active' }); delete f.code; delete f.on;
    const sent = release(s, f, L); return one(say(pick(L, `You and *${f.name}* are now connected. You can split bills with each other.`, `Aap aur *${f.name}* jud gaye. Ab ek doosre ke saath bill split kar sakte hain.`, `आप और *${f.name}* जुड़ गए। अब एक दूसरे के साथ बिल बाँट सकते हैं।`) + sent.map(x => '\n' + x).join('')));
  }
  if (k === 'famfine') { const x = s.shares.find(y => y.id === ref); if (!x || x.off) return one(gone(L)); const f = s.family.find(m => m.id === x.with); return one(say(pick(L, `Okay. It stays in your ${x.cat || 'expenses'}.`, `Theek hai. Ye aapke ${x.cat || 'kharche'} me rahega.`, `ठीक है। यह आपके ${x.cat || 'खर्च'} में रहेगा।`), f?.bal < 0 ? { buttons: [btn('famclaim~' + f.id, pick(L, 'I paid them back', 'Maine de diye', 'मैंने दे दिए'))] } : undefined)); }
  if (k === 'famnot') {
    const x = s.shares.find(y => y.id === ref); if (!x || x.off) return one(gone(L)); const f = s.family.find(m => m.id === x.with), e = s.entries.find(y => y.id === x.entry);
    if (e) commit(s, 'edit', [['entries', null, e.id]]); x.off = true; if (f) { f.bal = r2(f.bal + x.amount); post(s, { account: f.account }, 'refuse', { share: x.id }); }
    return one(say(pick(L, `Removed. I told ${f?.name || 'them'} it is not yours.`, `Hata diya. ${f?.name || 'Unhe'} ko bata diya.`, `हटा दिया। ${f?.name || 'उन्हें'} को बता दिया।`)));
  }
  if (!byRef || byRef.status !== 'active') return one(gone(L));
  if (k === 'famrep') { s.pending = { type: 'fam_reply', with: byRef.id }; return one(say(pick(L, `Type your message to ${byRef.name}, up to ${NOTE} characters.`, `${byRef.name} ke liye message likhiye, ${NOTE} akshar tak.`, `${byRef.name} के लिए संदेश लिखें, ${NOTE} अक्षर तक।`), { buttons: [later(L)] })); }
  if (k === 'famclaim') return one(settleAsk(s, byRef, null, true, L)); if (k === 'famset') return one(settleAsk(s, byRef, null, false, L));
  if (k === 'famgot') return one(byRef.bal > 0 ? settle(s, byRef, Math.min(+v || byRef.bal, byRef.bal), L) : gone(L));
  if (k === 'famnotgot') { post(s, { account: byRef.account }, 'notgot', { amount: +v || 0 }); return one(say(pick(L, `Okay. I told ${byRef.name} you have not received it.`, `Theek hai. ${byRef.name} ko bata diya ki paise nahi mile.`, `ठीक है। ${byRef.name} को बता दिया कि पैसे नहीं मिले।`))); }
  return one(gone(L));
}

/* ---------- something arrived from another person ---------- */
export function receive(s, ev, now) {
  fam(s); if (!ev?.id || s.seen.includes(ev.id)) return []; s.seen.push(ev.id); if (s.seen.length > 100) s.seen.shift();
  const L = s.lang, f = s.family.find(x => x.account === ev.account && x.status === 'active'), name = clean(ev.name, 24) || 'Someone', one = r => [r], note = clean(ev.note, NOTE), says = who => (note && !f?.mute ? `\n${pick(L, `${who} says`, `${who} ka message`, `${who} का संदेश`)}: “${note}”` : '');
  if (ev.type === 'invite') {
    const b = ev.split, at = ev.email || showPhone(ev.phone || ''); if (s.family.some(x => x.account === ev.account && x.status === 'active')) { post(s, { account: ev.account }, 'accepted', { code: ev.code }); return []; } // already connected from this side
    s.invites = [...s.invites.filter(x => x.account !== ev.account), { code: ev.code, account: ev.account, phone: ev.phone, email: ev.email, name }].slice(-20);
    const safe = pick(L, 'Accept to connect. They cannot see your other spending.', 'Judne ke liye accept kijiye. Aapke baaki kharche unhe nahi dikhenge.', 'जुड़ने के लिए स्वीकार करें। आपके बाकी खर्च उन्हें नहीं दिखेंगे।');
    return one(say((b?.amount > 0 ? pick(L, `*${name}* (${at}) wants to split a bill with you: ${clean(b.item, 60)}\nYour part: *${rupees(b.amount)}* of ${rupees(b.total)}`, `*${name}* (${at}) aapke saath bill split karna chahte hain: ${clean(b.item, 60)}\nAapka hissa: *${rupees(b.amount)}* (kul ${rupees(b.total)})`, `*${name}* (${at}) आपके साथ बिल बाँटना चाहते हैं: ${clean(b.item, 60)}\nआपका हिस्सा: *${rupees(b.amount)}* (कुल ${rupees(b.total)})`) : pick(L, `*${name}* (${at}) wants to connect with you, so you can split bills with each other.`, `*${name}* (${at}) aapse judna chahte hain, taaki aap ek doosre ke saath bill split kar sakein.`, `*${name}* (${at}) आपसे जुड़ना चाहते हैं, ताकि आप एक दूसरे के साथ बिल बाँट सकें।`)) + `\n\n${safe}`, { buttons: [btn('famacc~' + ev.code, pick(L, 'Accept', 'Accept', 'स्वीकार करें')), btn('famdec~' + ev.code, pick(L, 'Decline', 'Mana karo', 'मना करें'))] }));
  }
  if (ev.type === 'accepted' || ev.type === 'declined') {
    const m = s.family.find(x => x.code && x.code === ev.code && x.status === 'invited');
    if (!m) { if (ev.type === 'accepted' && !f) post(s, { account: ev.account }, 'left', {}); return []; } // removed or used already: the other side should not think we are connected
    delete m.code; delete m.on;
    if (ev.type === 'declined') { s.family = s.family.filter(x => x !== m); return one(say(pick(L, `${m.name} declined your request.`, `${m.name} ne request mana kar di.`, `${m.name} ने अनुरोध मना कर दिया।`) + (m.wait ? ' ' + pick(L, 'Your bill has not changed.', 'Aapka bill waisa hi hai.', 'आपका बिल वैसा ही है।') : ''))); }
    if (m.auto && ev.name) m.name = free(s, name, m); delete m.auto; Object.assign(m, { status: 'active', account: ev.account, email: ev.email || m.email, phone: ev.phone || m.phone }); const sent = release(s, m, L);
    return one(say(pick(L, `*${m.name}* accepted your request.`, `*${m.name}* ne request accept kar li.`, `*${m.name}* ने अनुरोध स्वीकार कर लिया।`) + (sent.length ? '\n' + sent.join('\n') : ' ' + pick(L, 'Now you can split bills with each other.', 'Ab aap ek doosre ke saath bill split kar sakte hain.', 'अब आप एक दूसरे के साथ बिल बाँट सकते हैं।'))));
  }
  if (!f) return []; // only connected members can send anything else
  if (ev.type === 'share') {
    if (!(ev.amount > 0) || ev.amount > 1e8) return []; const cat = findBudget(s, ev.cat)?.name || CATEGORIES.find(c => same(c, ev.cat)) || 'Other', item = clean(ev.item, 60) || cat;
    const open = s.pending; addEntries(s, [{ item, amount: r2(ev.amount), cat, day: ev.day }], now, L, 'family'); s.pending = open; const e = newest(s); s.undo.at(-1).got = ev.share; s.undo.at(-1).label = 'share';
    s.shares.push({ id: ev.share, dir: 'in', with: f.id, who: f.name, entry: e.id, amount: r2(ev.amount), item, cat }); if (s.shares.length > 200) s.shares.shift(); f.bal = r2(f.bal - ev.amount);
    return one(say(pick(L, `*${f.name}* shared an expense with you: ${item}\nYour part: *${rupees(ev.amount)}* of ${rupees(ev.total)}`, `*${f.name}* ne aapke saath kharcha share kiya: ${item}\nAapka hissa: *${rupees(ev.amount)}* (kul ${rupees(ev.total)})`, `*${f.name}* ने आपके साथ खर्च साझा किया: ${item}\nआपका हिस्सा: *${rupees(ev.amount)}* (कुल ${rupees(ev.total)})`) + says(f.name) + `\n\n${pick(L, `Added to your ${cat}.`, `Aapke ${cat} me jod diya.`, `आपके ${cat} में जोड़ दिया।`)} ${f.bal < 0 ? pick(L, `You owe ${f.name} ${rupees(-f.bal)} in total.`, `Aapko ${f.name} ko kul ${rupees(-f.bal)} dene hain.`, `आपको ${f.name} को कुल ${rupees(-f.bal)} देने हैं।`) : `${f.name}: ${owes(f, L)}.`}`,
      { buttons: [btn('famfine~' + ev.share, pick(L, 'Okay', 'Theek hai', 'ठीक है')), btn('famrep~' + f.id, pick(L, 'Reply', 'Jawab do', 'जवाब दें')), btn('famnot~' + ev.share, pick(L, 'Not mine', 'Mera nahi hai', 'मेरा नहीं है'))] }));
  }
  if (ev.type === 'refuse') { const x = s.shares.find(y => y.id === ev.share && y.dir === 'out' && y.with === f.id); if (!x || x.off) return []; giveBack(s, x); return one(say(pick(L, `${f.name} says ${x.item} is not theirs. ${rupees(x.amount)} is back in your expenses.`, `${f.name} ne kaha ${x.item} unka nahi hai. ${rupees(x.amount)} wapas aapke kharche me hai.`, `${f.name} ने कहा ${x.item} उनका नहीं है। ${rupees(x.amount)} वापस आपके खर्च में है।`))); }
  if (ev.type === 'unshare') { const x = s.shares.find(y => y.id === ev.share && y.dir === 'in' && y.with === f.id); if (!x || x.off) return []; x.off = true; f.bal = r2(f.bal + x.amount); if (s.entries.some(e => e.id === x.entry)) commit(s, 'edit', [['entries', null, x.entry]]); return one(say(pick(L, `${f.name} took back ${x.item} (${rupees(x.amount)}). It is removed from your expenses.`, `${f.name} ne ${x.item} (${rupees(x.amount)}) wapas le liya. Aapke kharche se hata diya.`, `${f.name} ने ${x.item} (${rupees(x.amount)}) वापस ले लिया। आपके खर्च से हटा दिया।`))); }
  if (ev.type === 'note') return note && !f.mute ? one(say(`*${f.name}*: “${note}”`, { buttons: [btn('famrep~' + f.id, pick(L, 'Reply', 'Jawab do', 'जवाब दें'))] })) : [];
  if (ev.type === 'claim') { const a = Math.min(r2(+ev.amount || 0), Math.max(0, f.bal)); return a > 0 ? one(say(pick(L, `*${f.name}* says they paid you back *${rupees(a)}*. Did you get it?`, `*${f.name}* ka kehna hai ki *${rupees(a)}* de diye. Mil gaye?`, `*${f.name}* का कहना है कि *${rupees(a)}* दे दिए। मिल गए?`), { buttons: [btn(`famgot:${a}~${f.id}`, pick(L, 'Yes, received', 'Haan, mil gaye', 'हाँ, मिल गए')), btn(`famnotgot:${a}~${f.id}`, pick(L, 'Not yet', 'Abhi nahi', 'अभी नहीं'))] })) : []; }
  if (ev.type === 'settled') { const a = r2(+ev.amount || 0); if (!(a > 0)) return []; f.bal = r2(f.bal + a); return one(say(pick(L, `${f.name} confirmed your payment of *${rupees(a)}*.\n${f.name}: ${owes(f, L)}.`, `${f.name} ne *${rupees(a)}* milne ki pushti ki.\n${f.name}: ${owes(f, L)}.`, `${f.name} ने *${rupees(a)}* मिलने की पुष्टि की।\n${f.name}: ${owes(f, L)}।`))); }
  if (ev.type === 'notgot') return one(say(pick(L, `${f.name} has not received ${rupees(+ev.amount || 0)} yet.`, `${f.name} ko ${rupees(+ev.amount || 0)} abhi nahi mile.`, `${f.name} को ${rupees(+ev.amount || 0)} अभी नहीं मिले।`)));
  if (ev.type === 'left') { s.family = s.family.filter(x => x !== f); return one(say(pick(L, `${f.name} is no longer connected with you. Saved expenses stay.`, `${f.name} ab aapse jude nahi hain. Purane kharche rahenge.`, `${f.name} अब आपसे जुड़े नहीं हैं। पुराने खर्च रहेंगे।`))); }
  return [];
}
