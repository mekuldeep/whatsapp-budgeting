// Family members: invites, sharing an expense, notes, and who owes whom. Like the engine, this only changes one person's own books.
// Anything meant for another person is put in state.outbox; the service delivers it, and it arrives there through receive().
import { rupees, say, btn, row, pick, commit, same, plain, cap, newest, addEntries, findBudget, saveEntry, CATEGORIES, tokens, slip, dayKey } from './engine.js';

const r2 = n => Math.round(n * 100) / 100, MAX_MEMBERS = 10, INVITES_A_DAY = 5, NOTE = 200;
const id = () => { const a = new Uint8Array(8); globalThis.crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };
const clean = (s, n) => [...String(s || '').replace(/[*_~`\n\r]+/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, n).join('').trim();
export const familyState = () => ({ family: [], shares: [], outbox: [], seen: [], invites: [] });
const fam = s => { for (const k of ['family', 'shares', 'outbox', 'seen', 'invites']) s[k] ??= []; return s; };
const post = (s, to, type, data) => s.outbox.push({ id: id(), to, type, name: s.user.name || '', ...data });

/* ---------- people ---------- */
const RELATIONS = [['Brother', 'brother|bro|bhai|bhaiya|bhaiyya|भाई|भैया'], ['Sister', 'sister|sis|behen|behan|bahan|didi|बहन|दीदी'], ['Wife', 'wife|patni|biwi|पत्नी'], ['Husband', 'husband|hubby|pati|पति'], ['Mother', 'mother|mom|mum|mummy|mumma|maa|ammi|माँ|मां|मम्मी'], ['Father', 'father|dad|daddy|papa|pitaji|abbu|पापा|पिताजी'], ['Son', 'son|beta|बेटा|बेटे'], ['Daughter', 'daughter|beti|बेटी'], ['Friend', 'friend|dost|दोस्त'], ['Partner', 'partner']];
const words = t => String(t).toLowerCase().replace(/[’']s\b/g, '').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
const relation = w => RELATIONS.find(([, r]) => new RegExp(`^(?:${r})$`).test(w))?.[0];
const digits = t => String(t).replace(/[०-९]/g, d => '०१२३४५६७८९'.indexOf(d));
const PHONE = /(?:\+?91[\s-]?|\b0)?([6-9]\d{4})[\s-]?(\d{5})(?!\d)/;
export const phoneIn = t => { const m = digits(t).match(PHONE); return m ? m[1] + m[2] : null; };
const showPhone = p => `${p.slice(0, 5)} ${p.slice(5)}`;
const active = s => s.family.filter(f => f.status === 'active');
// A member is found by their name or by any word for the same relation, so "bhai" finds "Brother".
const people = (s, text) => { const w = words(text), rel = w.map(relation).filter(Boolean); return s.family.filter(f => words(f.name).every(x => w.includes(x)) || (f.rel && rel.includes(f.rel))); };
const personWords = (f, w) => words(f.name).includes(w) || (f.rel && relation(w) === f.rel);

/* ---------- reading a message ---------- */
const ADD = /(^| )(add|invite|connect|jodo|jod|joro|link|जोड़ो|जोड़ो|जोड़ें)( |$)/, GROUP = /(^| )(family|parivar|parivaar|member|members|परिवार|सदस्य)( |$)/;
const DROP_NAME = /^(add|invite|connect|jodo|jod|joro|link|my|mera|meri|mere|apne|apni|the|a|an|new|in|this|chat|to|into|family|member|members|parivar|parivaar|number|no|phone|mobile|contact|whatsapp|please|pls|with|and|is|as|his|her|name|ko|ka|ki|ke|me|mein|hai|kar|karo|do|जोड़ो|जोड़ो|मेरे|मेरा|मेरी|को|में|परिवार)$/;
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
  const { text, note } = splitNote(raw), phone = phoneIn(text), t = digits(text).replace(PHONE, ' ').toLowerCase().replace(/(\d),(?=\d{2,3}\b)/g, '$1'), w = words(t), j = w.join(' '); if (!SHARE.test(j) || /(^| )(pdf|statement|report|excel|csv|export)( |$)/.test(j)) return null;
  if (GUIDED.test(j)) return { guided: true, last: /(^| )(it|this|that|last)( |$)/.test(j), note, who: [] };
  const has = x => new RegExp(`(^| )(${x})( |$)`).test(j), pc = t.match(/(\d{1,3}(?:\.\d+)?)\s*(?:%|percent|per cent|pratishat|प्रतिशत)/), equal = has('equal|equally|half|aadha|barabar|आधा|बराबर'), full = has('full|all|whole|poora|pura|assign'), split = has('share|split|divide|baanto|baant|baato|शेयर|बाँटो|बांटो');
  const nums = tokens(pc ? t.replace(pc[0], ' ') : t).filter(x => x.num > 0).map(x => r2(x.num)), g = target(s, w), who = phone ? s.family.filter(f => f.phone === phone) : g.who, onlyAmount = nums.length === 1 && w.every(x => /^\d/.test(x) || DROP_ITEM.test(x));
  if (!who.length && !phone && !g.rel) {
    if (!g.other && !nums.length && !pc && !equal && !GROUP.test(j) && (has('payments|transactions|expenses|kharche|summary|report|list') || (has('all|sab|saare') && has('expense|payment|kharcha')))) return null; // "share all UPI expenses" asks to see them
    if (g.other && (findBudget(s, g.other) || CATEGORIES.some(c => same(c, g.other)) || has('budgets?|funds?|goals?') || findBudget(s, (j.match(/(?:^| )from (.+?) to /) || [])[1]))) return null; // "send 500 from Food to Trip" is about budgets
    if (!(g.other && (nums.length || pc || equal || has('expense|bill|this|it'))) && !GROUP.test(j) && !(split && (pc || equal || has('expense|bill|this|it'))) && nums.length < 2 && !onlyAmount) return null;
  }
  const item = w.filter(x => !DROP_ITEM.test(x) && !g.used.includes(x) && !/^\d+(k|rs|l|lakh|cr)?$/.test(x)).join(' ');
  return { who, rel: g.rel, other: g.other, phone, percent: pc ? +pc[1] : equal ? 50 : null, nums, full, split, item, note, of: / of /.test(j) };
}
const old = e => SHARE.test(words(e.item).join(' ')); // saved by mistake from a message like this one
function findItem(s, q, total) { // the newest expense with this name, spelling mistakes allowed; with a total, that amount too
  const core = a => { const b = a.filter(x => !/^(bill|expense|payment)$/.test(x)); return b.length ? b : a; }, want = core(words(q));
  return [...s.entries].reverse().find(e => { const have = core(words(e.item)); return !old(e) && (!total || e.amount === total) && (want.every(x => have.some(y => near(x, y))) || have.every(x => want.some(y => near(x, y)))); });
}

/* ---------- replies ---------- */
const later = L => btn('cancel', pick(L, 'Cancel', 'Cancel', 'रद्द करें'));
const owes = (f, L) => (f.bal > 0 ? pick(L, `owes you ${rupees(f.bal)}`, `ko aapko ${rupees(f.bal)} dene hain`, `को आपको ${rupees(f.bal)} देने हैं`) : f.bal < 0 ? pick(L, `you owe ${rupees(-f.bal)}`, `- aapko ${rupees(-f.bal)} dene hain`, `- आपको ${rupees(-f.bal)} देने हैं`) : pick(L, 'all settled', 'hisaab barabar', 'हिसाब बराबर'));
const addHint = L => pick(L, 'Type their name and WhatsApp number, such as "brother 98564 76548".', 'Unka naam aur WhatsApp number likhiye, jaise "bhai 98564 76548".', 'उनका नाम और WhatsApp नंबर लिखें, जैसे "भाई 98564 76548"।');
function view(s, L) {
  if (!s.family.length) { s.pending = { type: 'fam_add', ask: 'who' }; return say(pick(L, 'You have no family members yet.', 'Abhi koi family member nahi hai.', 'अभी कोई परिवार सदस्य नहीं है।') + '\n' + addHint(L), { buttons: [later(L)] }); }
  return say(`*${pick(L, 'Your family members', 'Aapke family members', 'आपके परिवार के सदस्य')} (${s.family.length})*\n\n` + s.family.map(f => `*${f.name}*${f.phone ? ` (${showPhone(f.phone)})` : ''}\n${f.status === 'active' ? `${pick(L, 'Connected', 'Juda hua', 'जुड़े हुए')}, ${f.bal > 0 ? pick(L, `owes you ${rupees(f.bal)}`, `aapko ${rupees(f.bal)} dene hain`, `आपको ${rupees(f.bal)} देने हैं`) : f.bal < 0 ? pick(L, `you owe ${rupees(-f.bal)}`, `aap par ${rupees(-f.bal)} baaki`, `आप पर ${rupees(-f.bal)} बाकी`) : owes(f, L)}` : pick(L, 'Invited, not accepted yet', 'Invite bheja hai, abhi accept nahi kiya', 'न्योता भेजा है, अभी स्वीकार नहीं')}`).join('\n\n') + '\n\n' + pick(L, `To remove someone, type "remove ${s.family[0].name}".`, `Hatane ke liye likhiye "${s.family[0].name} ko hatao".`, `हटाने के लिए लिखें "${s.family[0].name} को हटाओ"।`), { buttons: [btn('famadd', pick(L, 'Add family member', 'Member jodo', 'सदस्य जोड़ें'))] });
}
function addStep(s, L) { // asks only for what is missing, then confirms
  const p = s.pending;
  if (!p.phone || !p.name) { p.ask = 'who'; return say(p.name ? pick(L, `What is ${p.name}'s 10-digit WhatsApp number?`, `${p.name} ka 10 ank ka WhatsApp number kya hai?`, `${p.name} का 10 अंकों का WhatsApp नंबर क्या है?`) : p.phone ? pick(L, 'What should I call them? For example, brother or Priya.', 'Inka naam kya rakhein? Jaise bhai ya Priya.', 'इनका नाम क्या रखें? जैसे भाई या प्रिया।') : addHint(L), { buttons: [later(L)] }); }
  const drop = r => { s.pending = null; return r; };
  if (p.phone === s.user.phone) return drop(say(pick(L, 'That is your own number.', 'Ye to aapka apna number hai.', 'यह तो आपका अपना नंबर है।')));
  const had = s.family.find(f => f.phone === p.phone); if (had?.status === 'active') return drop(say(pick(L, `${had.name} is already in your family.`, `${had.name} pehle se family me hai.`, `${had.name} पहले से परिवार में है।`)));
  if (!had && s.family.length >= MAX_MEMBERS) return drop(say(pick(L, `You can have up to ${MAX_MEMBERS} family members.`, `Zyada se zyada ${MAX_MEMBERS} member ho sakte hain.`, `ज़्यादा से ज़्यादा ${MAX_MEMBERS} सदस्य हो सकते हैं।`)));
  if (s.family.some(f => f !== had && same(f.name, p.name))) { const n = p.name; p.name = null; p.ask = 'who'; return say(pick(L, `You already have someone called ${n}. What should I call this person?`, `${n} naam pehle se hai. Inka naam kya rakhein?`, `${n} नाम पहले से है। इनका नाम क्या रखें?`), { buttons: [later(L)] }); }
  if (!s.user.name) { p.ask = 'me'; return say(pick(L, `What is your name? ${p.name} will see it on the invite.`, `Aapka naam kya hai? ${p.name} ko invite me dikhega.`, `आपका नाम क्या है? ${p.name} को न्योते में दिखेगा।`), { buttons: [later(L)] }); }
  p.ask = 'ok';
  return say(pick(L, `Invite *${p.name}* (${showPhone(p.phone)}) to your family?\nThey must accept before you can share expenses.`, `*${p.name}* (${showPhone(p.phone)}) ko family me invite karein?\nUnke accept karne ke baad hi kharcha share hoga.`, `*${p.name}* (${showPhone(p.phone)}) को परिवार में न्योता दें?\nउनके स्वीकार करने के बाद ही खर्च साझा होगा।`), { buttons: [btn('faminv', pick(L, 'Send invite', 'Invite bhejo', 'न्योता भेजें')), later(L)] });
}
function invite(s, now, L) {
  const p = s.pending, day = now.toISOString().slice(0, 10), u = s.user; s.pending = null;
  if (u.inv?.day !== day) u.inv = { day, n: 0 }; if (u.inv.n >= INVITES_A_DAY) return say(pick(L, 'You have sent 5 invites today. Please try again tomorrow.', 'Aaj 5 invite ho gaye. Kal dobara koshish kijiye.', 'आज 5 न्योते हो गए। कल दोबारा कोशिश करें।'));
  u.inv.n++; const code = id(); let f = s.family.find(x => x.phone === p.phone); if (!f) s.family.push(f = { id: id(), phone: p.phone, bal: 0 });
  Object.assign(f, { name: p.name, rel: p.rel || null, status: 'invited', code }); post(s, { phone: p.phone }, 'invite', { code });
  return say(pick(L, `Invite sent to *${f.name}*. I will tell you when they accept.`, `*${f.name}* ko invite bhej diya. Accept karte hi bata dunga.`, `*${f.name}* को न्योता भेज दिया। स्वीकार करते ही बता दूँगा।`));
}
const cur = (s, p) => s.entries.find(x => x.id === p.entry) || p.fresh || null;
function pickMember(s, L) { // no name was given, the name is unknown, or two people match
  const p = s.pending, list = active(s), n = p?.unknown, mine = n && s.user.name && same(n, s.user.name); if (!list.length) { s.pending = null; return view(s, L); }
  return say((mine ? pick(L, `*${n}* is your own name. `, `*${n}* to aapka naam hai. `, `*${n}* तो आपका नाम है। `) : n ? pick(L, `*${n}* is not in your family list. `, `*${n}* aapki family list me nahi hai. `, `*${n}* आपकी परिवार सूची में नहीं है। `) : '') + pick(L, 'Who do you want to split it with?', 'Kiske saath baantna hai?', 'किसके साथ बाँटना है?'), { listTitle: pick(L, 'Choose member', 'Member chuniye', 'सदस्य चुनें'), list: [...list.slice(0, 9).map(f => row('fampick:' + f.id, f.name, owes(f, L))), row('famadd', pick(L, '+ Add family member', '+ Naya member', '+ नया सदस्य'))] });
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
  const p = s.pending, e = cur(s, p), drop = r => { s.pending = null; return r; }; p.ask = null;
  if (!s.family.length) { s.pending = { type: 'fam_add', ask: 'who' }; const r = addStep(s, L); return { ...r, text: pick(L, 'Add a family member first. ', 'Pehle ek family member jodiye. ', 'पहले एक परिवार सदस्य जोड़ें। ') + r.text }; }
  if (!p.with && !p.unknown && !p.many && active(s).length === 1) p.with = active(s)[0].id;
  let f = s.family.find(x => x.id === p.with);
  if (f && f.status !== 'active') return drop(say(pick(L, `${f.name} has not accepted your invite yet, so I can't send it. I will tell you when they do.`, `${f.name} ne abhi invite accept nahi kiya, isliye bhej nahi sakta. Accept karte hi bata dunga.`, `${f.name} ने अभी न्योता स्वीकार नहीं किया, इसलिए भेज नहीं सकता। करते ही बता दूँगा।`)));
  if (!f && (p.unknown || !active(s).length)) return pickMember(s, L);
  if (!e) return p.item ? askTotal(s, L) : pickExpense(s, L);
  if (!f) return pickMember(s, L);
  if (p.percent) p.amount = r2(e.amount * p.percent / 100);
  if (!(p.amount > 0) || p.amount > e.amount) { const over = p.amount > e.amount; p.amount = p.percent = null; return say((over ? pick(L, `${cap(e.item)} is only ${rupees(e.amount)}. `, `${cap(e.item)} sirf ${rupees(e.amount)} ka hai. `, `${e.item} सिर्फ़ ${rupees(e.amount)} का है। `) : `*${cap(e.item)}: ${rupees(e.amount)}*\n`) + pick(L, `How much is ${f.name}'s part? Tap Half, or type an amount such as ${Math.max(1, Math.round(e.amount / 4))} or 30%.`, `${f.name} ka hissa kitna hai? Aadha dabaiye, ya amount likhiye jaise ${Math.max(1, Math.round(e.amount / 4))} ya 30%.`, `${f.name} का हिस्सा कितना है? आधा दबाएँ, या रकम लिखें जैसे ${Math.max(1, Math.round(e.amount / 4))} या 30%।`), { buttons: [btn('famhalf', pick(L, 'Half', 'Aadha', 'आधा')), btn('famfull', pick(L, 'Full amount', 'Poora', 'पूरा')), later(L)] }); }
  return say(parts(e, p.amount, f, L) + (p.note ? `\n${pick(L, 'Message', 'Message', 'संदेश')}: “${p.note}”` : '') + (p.fresh ? '\n' + pick(L, 'This is saved as a new expense too.', 'Ye naya kharcha bhi save hoga.', 'यह नया खर्च भी सेव होगा।') : '') + '\n\n' + pick(L, `Send this to ${f.name}?`, `${f.name} ko bhejein?`, `${f.name} को भेजें?`),
    { buttons: [btn('famyes', pick(L, 'Yes, send', 'Haan, bhejo', 'हाँ, भेजें')), ...(p.guessed ? [btn('famother', pick(L, 'Another expense', 'Doosra kharcha', 'दूसरा खर्च'))] : []), btn('famnote', p.note ? pick(L, 'Change message', 'Message badlo', 'संदेश बदलें') : pick(L, 'Add a message', 'Message jodo', 'संदेश जोड़ें')), ...(p.guessed ? [] : [later(L)])] });
}
function share(s, now, L) {
  const p = s.pending, f = s.family.find(x => x.id === p.with); let e = cur(s, p); s.pending = null; if (!e || f?.status !== 'active' || !(p.amount > 0) || p.amount > e.amount) return null;
  if (e === p.fresh) { addEntries(s, [{ item: e.item, amount: e.amount, cat: e.cat, day: e.day }], now, L); s.pending = null; e = newest(s); }
  const left = r2(e.amount - p.amount), x = { id: id(), dir: 'out', with: f.id, entry: e.id, was: { ...e }, amount: p.amount, item: e.item, note: p.note || '' };
  commit(s, 'share', [['entries', left > 0 ? { ...e, amount: left } : null, e.id]]); s.undo.at(-1).share = x.id;
  s.shares.push(x); if (s.shares.length > 200) s.shares.shift(); f.bal = r2(f.bal + p.amount);
  post(s, { account: f.account }, 'share', { share: x.id, item: e.item, cat: e.cat, day: e.day, amount: p.amount, total: e.amount, note: x.note });
  return say(pick(L, `Sent to ${f.name}.`, `${f.name} ko bhej diya.`, `${f.name} को भेज दिया।`) + `\n\n${parts(e, p.amount, f, L)}\n\n` + pick(L, `${f.name} ${owes(f, L)} in total.`, `Kul: ${f.name} ${owes(f, L)}.`, `कुल: ${f.name} ${owes(f, L)}।`), { buttons: [btn('undo', pick(L, 'Undo', 'Undo', 'वापस लें'))] });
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
function leave(s, f, L) { s.family = s.family.filter(x => x !== f); if (f.account) post(s, { account: f.account }, 'left', {}); return say(pick(L, `${f.name} is removed. Your saved expenses are still there.`, `${f.name} ko family se hata diya. Purane kharche rahenge.`, `${f.name} को परिवार से हटा दिया। पुराने खर्च रहेंगे।`)); }
const gone = L => say(pick(L, 'That choice is no longer active.', 'Ye option ab active nahi hai.', 'यह विकल्प अब सक्रिय नहीं है।'));

/* ---------- typed messages: returns a reply, or null when the message is not about family ---------- */
export function familyText(s, text, now, L) {
  fam(s); const p = s.pending, one = r => ({ replies: [r] }), w = words(digits(text)), t = w.join(' ');
  if (/^fam_/.test(p?.type || '')) {
    if (/^(cancel|stop|no|nahi|rehne do|leave it|not now|रद्द|नहीं)$/.test(t)) { s.pending = null; return one(say(pick(L, 'Okay, cancelled.', 'Theek hai, cancel kar diya.', 'ठीक है, रद्द कर दिया।'))); }
    const yes = /^(yes|yes please|haan|ha|ok|okay|sure|send|send it|share|confirm|theek hai|हाँ|हां|ठीक है)$/.test(t);
    if (p.type === 'fam_add') {
      if (p.ask === 'ok' && yes) return one(invite(s, now, L));
      if (p.ask === 'me' && w.length <= 3 && /\p{L}/u.test(text) && !/\d/.test(t)) { s.user.name = clean(cap(text.replace(/^(?:my name is|i am|i'm|mera naam|मेरा नाम) /i, '').replace(/ (?:hai|है)$/i, '')), 24); return one(addStep(s, L)); }
      if (p.ask === 'who' && w.length <= 9) {
        const x = whoIs(text), bad = !x.phone && /(?:^|\D)(?:91[\s-]?)?[6-9]\d{4}/.test(digits(text)) && !/[1-9]0{3,}(?!\d)/.test(digits(text)); // "30000" is an amount, not a wrong number
        if (bad) return one(say(pick(L, 'That number does not look right. An Indian mobile number has 10 digits.', 'Ye number sahi nahi lag raha. Mobile number 10 ank ka hota hai.', 'यह नंबर सही नहीं लग रहा। मोबाइल नंबर 10 अंकों का होता है।'), { buttons: [later(L)] }));
        if (x.phone || (x.name && !/\d/.test(t) && w.length <= 4)) { p.phone = x.phone || p.phone; p.name = x.name || p.name; p.rel = x.rel || p.rel; return one(addStep(s, L)); }
      }
    }
    if (p.type === 'fam_share') {
      if (p.ask === 'note') { p.ask = null; p.note = clean(text, NOTE); return one(shareStep(s, L)); }
      if (yes && p.with && p.amount && !p.ask) return one(share(s, now, L) || gone(L));
      const pc = digits(text).match(/^\D{0,12}(\d{1,3}(?:\.\d+)?)\s*(?:%|percent|प्रतिशत)\D{0,12}$/i), am = digits(text).replace(/,/g, '').match(/^(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)\s*(?:rs|rupees|rupaye)?$/i);
      if ((pc || (am && !p.ask) || /^(half|aadha|equal|equally|आधा)$/.test(t)) && cur(s, p)) { p.percent = pc ? Math.min(100, +pc[1]) : am ? null : 50; p.amount = am ? r2(+am[1]) : null; return one(shareStep(s, L)); }
      if (['exp', 'new', 'total'].includes(p.ask) && !SHARE.test(t)) {
        const nums = tokens(text).filter(x => x.num > 0).map(x => r2(x.num)), item = w.filter(x => !/^\d/.test(x) && !DROP_ITEM.test(x)).join(' '), total = nums.length === 1 && nums[0] <= 1e8 ? nums[0] : null, name = item || (p.ask === 'total' ? p.item : '');
        const e = !total && item && p.ask !== 'total' && findItem(s, item); if (e) { p.entry = e.id; return one(shareStep(s, L)); }
        if (total && name && w.length <= 8) { p.fresh = fresh(s, name, total, now); return one(shareStep(s, L)); }
        if (item && !nums.length && w.length <= 5 && p.ask !== 'total') { p.item = item; return one(askTotal(s, L)); }
      }
      const who = people(s, text); if (who.length === 1 && w.length <= 3) { p.with = who[0].id; p.unknown = null; return one(shareStep(s, L)); }
    }
    if (p.type === 'fam_reply') { const f = s.family.find(x => x.id === p.with); s.pending = null; if (!f) return one(gone(L)); post(s, { account: f.account }, 'note', { note: clean(text, NOTE) }); return one(say(pick(L, `Sent to ${f.name}.`, `${f.name} ko bhej diya.`, `${f.name} को भेज दिया।`))); }
    if (p.type === 'fam_remove' && yes) { const f = s.family.find(x => x.id === p.with); s.pending = null; return one(f ? leave(s, f, L) : gone(L)); }
  }
  const phone = phoneIn(text), who = people(s, text), f = who[0];
  if (ADD.test(t) && w.length <= 14 && (phone || GROUP.test(t) || (w.some(relation) && !/\d/.test(t)))) { const x = whoIs(text); s.pending = { type: 'fam_add', phone: x.phone, name: x.name, rel: x.rel }; return one(addStep(s, L)); }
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
  if (x.phone && !x.who.length) { s.pending = { type: 'fam_add', phone: x.phone, name: x.rel || null, rel: x.rel, ask: 'who' }; const a = addStep(s, L); return one({ ...a, text: pick(L, 'Add them to your family first. ', 'Pehle unhe family me jodiye. ', 'पहले उन्हें परिवार में जोड़ें। ') + a.text }); }
  if (!s.family.length || (x.rel && !x.who.length)) { s.pending = { type: 'fam_add', name: x.rel || x.other, rel: x.rel, ask: 'who' }; const a = addStep(s, L); return one({ ...a, text: pick(L, 'Add them to your family first. ', 'Pehle unhe family me jodiye. ', 'पहले उन्हें परिवार में जोड़ें। ') + a.text }); }
  const q = s.pending = { type: 'fam_share', with: x.who.length === 1 ? x.who[0].id : null, many: x.who.length > 1, unknown: x.who.length ? null : x.other || null, note: x.note };
  if (x.guided) { if (x.last) q.entry = newest(s)?.id; return one(shareStep(s, L)); }
  let [a, b] = [Math.max(...x.nums, 0) || null, x.nums.length > 1 ? Math.min(...x.nums) : null], total = null, part = null; const e = x.item ? findItem(s, x.item) : null, last = newest({ ...s, entries: s.entries.filter(y => !old(y)) });
  if (x.nums.length > 1) { total = a; part = b; } else if (a && x.percent) total = a; // two amounts: the bigger is the bill, the smaller is their part
  else if (a && x.item) { if (e && a < e.amount) part = a; else if ((e && a === e.amount) || (x.split && !x.of)) total = a; else part = a; } else part = a;
  if (x.item) { const hit = total ? findItem(s, x.item, total) : e; if (hit) q.entry = hit.id; else if (total) q.fresh = fresh(s, x.item, total, now); else q.item = x.item; }
  else if (total) { const hit = [...s.entries].reverse().find(y => y.amount === total && !old(y)); if (hit) { q.entry = hit.id; q.guessed = true; } }
  else if (last && (!part || part <= last.amount)) { q.entry = last.id; q.guessed = true; }
  q.percent = x.percent > 100 ? null : x.percent ?? (part ? null : x.full ? 100 : x.split || total ? 50 : null); q.amount = part;
  return one(shareStep(s, L));
}
const fresh = (s, item, amount, now) => ({ item, amount: r2(amount), cat: findBudget(s, item)?.name || CATEGORIES.find(c => same(c, item)) || guess(s, item), day: dayKey(now) });
let guess = () => 'Other'; export const useGuess = f => { guess = f; };

/* ---------- buttons ---------- */
export function familyAction(s, k, v, ref, now, L) {
  fam(s); const p = s.pending, one = r => ({ replies: [r] }), live = !ref || String(p?.n) === ref, byRef = s.family.find(f => f.id === ref);
  if (k === 'famadd') { s.pending = { type: 'fam_add', ask: 'who' }; return one(addStep(s, L)); }
  if (k === 'faminv') return one(p?.type === 'fam_add' && p.phone && p.name && live ? invite(s, now, L) : gone(L));
  if (k === 'famsplit') { const e = s.entries.find(x => x.id === ref); if (!e) return one(gone(L)); s.pending = { type: 'fam_share', entry: e.id }; return one(shareStep(s, L)); }
  if (['famyes', 'famnote', 'famhalf', 'famfull', 'fampick', 'famexp', 'famnew', 'famother'].includes(k)) {
    if (p?.type !== 'fam_share' || !live) return one(gone(L));
    if (k === 'famyes') return one(share(s, now, L) || gone(L)); if (k === 'famfull') p.percent = 100;
    if (k === 'famexp') p.entry = v; if (k === 'famother') { if (p.percent) p.amount = null; Object.assign(p, { entry: null, fresh: null, item: null, guessed: false }); }
    if (k === 'famnew') { p.ask = 'new'; return one(say(pick(L, 'Type its name and total, such as "electricity bill 8000".', 'Naam aur total likhiye, jaise "bijli bill 8000".', 'नाम और कुल रकम लिखें, जैसे "बिजली बिल 8000"।'), { buttons: [later(L)] })); } if (k === 'famhalf') p.percent = 50; if (k === 'fampick') { p.with = v; p.unknown = null; }
    if (k === 'famnote') { p.ask = 'note'; return one(say(pick(L, `Type your message, up to ${NOTE} characters.`, `Apna message likhiye, ${NOTE} akshar tak.`, `अपना संदेश लिखें, ${NOTE} अक्षर तक।`), { buttons: [later(L)] })); }
    return one(shareStep(s, L));
  }
  if (k === 'famrm') { const f = p?.type === 'fam_remove' && live && s.family.find(x => x.id === p.with); s.pending = null; return one(f ? leave(s, f, L) : gone(L)); }
  if (k === 'famacc' || k === 'famdec') {
    const i = s.invites.find(x => x.code === ref); if (!i) return one(gone(L)); s.invites = s.invites.filter(x => x !== i); post(s, { account: i.account }, k === 'famacc' ? 'accepted' : 'declined', { code: i.code });
    if (k === 'famdec') return one(say(pick(L, `Okay, declined. ${i.name} cannot share anything with you.`, `Theek hai, mana kar diya. ${i.name} aapse kuch share nahi kar sakte.`, `ठीक है, मना कर दिया। ${i.name} आपसे कुछ साझा नहीं कर सकते।`)));
    let f = s.family.find(x => x.account === i.account || x.phone === i.phone); if (!f) s.family.push(f = { id: id(), bal: 0, name: s.family.some(x => same(x.name, i.name)) ? `${i.name} 2` : i.name }); Object.assign(f, { phone: i.phone, account: i.account, status: 'active' });
    return one(say(pick(L, `You and *${f.name}* are now connected. You can share expenses with each other.`, `Aap aur *${f.name}* jud gaye. Ab ek doosre se kharche share kar sakte hain.`, `आप और *${f.name}* जुड़ गए। अब एक दूसरे से खर्च साझा कर सकते हैं।`)));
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
    s.invites = [...s.invites.filter(x => x.account !== ev.account), { code: ev.code, account: ev.account, phone: ev.phone, name }].slice(-20);
    return one(say(pick(L, `*${name}* (${showPhone(ev.phone || '')}) wants to add you to their family on Hisaab.\nIf you accept, you can share expenses with each other. They cannot see your other spending.`, `*${name}* (${showPhone(ev.phone || '')}) aapko Hisaab par apni family me jodna chahte hain.\nAccept karne par aap ek doosre se kharche share kar sakte hain. Aapke baaki kharche unhe nahi dikhenge.`, `*${name}* (${showPhone(ev.phone || '')}) आपको हिसाब पर अपने परिवार में जोड़ना चाहते हैं।\nस्वीकार करने पर आप एक दूसरे से खर्च साझा कर सकते हैं। आपके बाकी खर्च उन्हें नहीं दिखेंगे।`), { buttons: [btn('famacc~' + ev.code, pick(L, 'Accept', 'Accept', 'स्वीकार करें')), btn('famdec~' + ev.code, pick(L, 'Decline', 'Mana karo', 'मना करें'))] }));
  }
  if (ev.type === 'accepted' || ev.type === 'declined') {
    const m = s.family.find(x => x.code && x.code === ev.code && x.status === 'invited'); if (!m) return []; delete m.code;
    if (ev.type === 'declined') { s.family = s.family.filter(x => x !== m); return one(say(pick(L, `${m.name} declined your family invite.`, `${m.name} ne family invite mana kar diya.`, `${m.name} ने न्योता मना कर दिया।`))); }
    m.status = 'active'; m.account = ev.account; return one(say(pick(L, `*${m.name}* accepted your invite. Now you can type "send 50 percent to ${m.name.toLowerCase()}".`, `*${m.name}* ne invite accept kar liya. Ab likhiye: "50 percent ${m.name.toLowerCase()} ko bhejo".`, `*${m.name}* ने न्योता स्वीकार कर लिया। अब लिखें: "50 प्रतिशत ${m.name} को भेजो"।`)));
  }
  if (!f) return []; // only connected members can send anything else
  if (ev.type === 'share') {
    if (!(ev.amount > 0) || ev.amount > 1e8) return []; const cat = findBudget(s, ev.cat)?.name || CATEGORIES.find(c => same(c, ev.cat)) || 'Other', item = clean(ev.item, 60) || cat;
    const open = s.pending; addEntries(s, [{ item, amount: r2(ev.amount), cat, day: ev.day }], now, L, 'family'); s.pending = open; const e = newest(s); s.undo.at(-1).got = ev.share; s.undo.at(-1).label = 'share';
    s.shares.push({ id: ev.share, dir: 'in', with: f.id, entry: e.id, amount: r2(ev.amount), item, cat }); if (s.shares.length > 200) s.shares.shift(); f.bal = r2(f.bal - ev.amount);
    return one(say(pick(L, `*${f.name}* shared an expense with you: ${item}\nYour part: *${rupees(ev.amount)}* of ${rupees(ev.total)}`, `*${f.name}* ne aapke saath kharcha share kiya: ${item}\nAapka hissa: *${rupees(ev.amount)}* (kul ${rupees(ev.total)})`, `*${f.name}* ने आपके साथ खर्च साझा किया: ${item}\nआपका हिस्सा: *${rupees(ev.amount)}* (कुल ${rupees(ev.total)})`) + says(f.name) + `\n\n${pick(L, `Added to your ${cat}.`, `Aapke ${cat} me jod diya.`, `आपके ${cat} में जोड़ दिया।`)} ${f.bal < 0 ? pick(L, `You owe ${f.name} ${rupees(-f.bal)} in total.`, `Aapko ${f.name} ko kul ${rupees(-f.bal)} dene hain.`, `आपको ${f.name} को कुल ${rupees(-f.bal)} देने हैं।`) : `${f.name}: ${owes(f, L)}.`}`,
      { buttons: [btn('famfine~' + ev.share, pick(L, 'Okay', 'Theek hai', 'ठीक है')), btn('famrep~' + f.id, pick(L, 'Reply', 'Jawab do', 'जवाब दें')), btn('famnot~' + ev.share, pick(L, 'Not mine', 'Mera nahi hai', 'मेरा नहीं है'))] }));
  }
  if (ev.type === 'refuse') { const x = s.shares.find(y => y.id === ev.share && y.dir === 'out' && y.with === f.id); if (!x || x.off) return []; giveBack(s, x); return one(say(pick(L, `${f.name} says ${x.item} is not theirs. ${rupees(x.amount)} is back in your expenses.`, `${f.name} ne kaha ${x.item} unka nahi hai. ${rupees(x.amount)} wapas aapke kharche me hai.`, `${f.name} ने कहा ${x.item} उनका नहीं है। ${rupees(x.amount)} वापस आपके खर्च में है।`))); }
  if (ev.type === 'unshare') { const x = s.shares.find(y => y.id === ev.share && y.dir === 'in' && y.with === f.id); if (!x || x.off) return []; x.off = true; f.bal = r2(f.bal + x.amount); if (s.entries.some(e => e.id === x.entry)) commit(s, 'edit', [['entries', null, x.entry]]); return one(say(pick(L, `${f.name} took back ${x.item} (${rupees(x.amount)}). It is removed from your expenses.`, `${f.name} ne ${x.item} (${rupees(x.amount)}) wapas le liya. Aapke kharche se hata diya.`, `${f.name} ने ${x.item} (${rupees(x.amount)}) वापस ले लिया। आपके खर्च से हटा दिया।`))); }
  if (ev.type === 'note') return note && !f.mute ? one(say(`*${f.name}*: “${note}”`, { buttons: [btn('famrep~' + f.id, pick(L, 'Reply', 'Jawab do', 'जवाब दें'))] })) : [];
  if (ev.type === 'claim') { const a = Math.min(r2(+ev.amount || 0), Math.max(0, f.bal)); return a > 0 ? one(say(pick(L, `*${f.name}* says they paid you back *${rupees(a)}*. Did you get it?`, `*${f.name}* ka kehna hai ki *${rupees(a)}* de diye. Mil gaye?`, `*${f.name}* का कहना है कि *${rupees(a)}* दे दिए। मिल गए?`), { buttons: [btn(`famgot:${a}~${f.id}`, pick(L, 'Yes, received', 'Haan, mil gaye', 'हाँ, मिल गए')), btn(`famnotgot:${a}~${f.id}`, pick(L, 'Not yet', 'Abhi nahi', 'अभी नहीं'))] })) : []; }
  if (ev.type === 'settled') { const a = r2(+ev.amount || 0); if (!(a > 0)) return []; f.bal = r2(f.bal + a); return one(say(pick(L, `${f.name} confirmed your payment of *${rupees(a)}*.\n${f.name}: ${owes(f, L)}.`, `${f.name} ne *${rupees(a)}* milne ki pushti ki.\n${f.name}: ${owes(f, L)}.`, `${f.name} ने *${rupees(a)}* मिलने की पुष्टि की।\n${f.name}: ${owes(f, L)}।`))); }
  if (ev.type === 'notgot') return one(say(pick(L, `${f.name} has not received ${rupees(+ev.amount || 0)} yet.`, `${f.name} ko ${rupees(+ev.amount || 0)} abhi nahi mile.`, `${f.name} को ${rupees(+ev.amount || 0)} अभी नहीं मिले।`)));
  if (ev.type === 'left') { s.family = s.family.filter(x => x !== f); return one(say(pick(L, `${f.name} left your family. Saved expenses stay.`, `${f.name} family se nikal gaye. Purane kharche rahenge.`, `${f.name} परिवार से निकल गए। पुराने खर्च रहेंगे।`))); }
  return [];
}
