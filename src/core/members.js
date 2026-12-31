// Family members: people this person spends on, such as a child or a parent. They need no account and no email. Each one is only a name,
// and an expense can carry a member's id, so that everything spent on them can be shown. Splitting with people who have accounts is in family.js.
import { rupees, say, btn, row, pick, same, cap, tokens, findBudget, rangeIn, rangeOf, shortDay, guessCat, dayKey } from './engine.js';
import { relation, mailIn } from './family.js';

const MAX = 20, id = () => 'm' + [...globalThis.crypto.getRandomValues(new Uint8Array(5))].map(x => x.toString(16).padStart(2, '0')).join('');
const words = t => String(t).toLowerCase().replace(/[’']s(?![\p{L}\p{M}])/gu, '').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean), r2 = n => Math.round(n * 100) / 100;
const clean = s => [...String(s || '').replace(/[*_~`<>\n\r]+/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, 24).join('').trim();
export const memberState = () => ({ members: [], notkin: [] });
const fix = s => { s.members ??= []; s.notkin ??= []; return s; };

/* ---------- who an expense is for ---------- */
// Shops and everyday words that also come before "'s". They never become a family member.
const NOT_NAMES = new Set("mcdonald mcdonalds macdonald domino dominos levi levis haldiram haldirams wendy denny kellogg lay nando hershey reddy bikaner bikanervala barista starbuck subway sainsbury macy lowe trader joe papajohn johnson dunkin today yesterday tomorrow month week year day morning evening night men man women woman kid kids child children boy girl boys girls baby lady ladies gent gents people everyone someone it that this what let who here there he she doctor driver maid cook teacher boss customer client landlord neighbour neighbor guard friend dost company office shop store market school college car bike house home ghar dog cat pet city hotel party".split(' '));
const PERSONAL = /(^| )(school|schools|college|tuition|tuitions|coaching|hostel|playschool|kindergarten|fees?|exam|uniform|birthday|haircut|pocket money|medicine|medicines|checkup|clothes|shoes|books|toys?|diapers?|dawai|dawa|kapde|joote|kitab|kitabe|स्कूल|फीस|फ़ीस|ट्यूशन|दवाई|दवा|कपड़े|जूते|किताबें|किताब)( |$)/;
const has = (m, w) => { const n = words(m.name); return n.length && n.every(x => w.includes(x) || w.includes(x + 's')); };
export const memberIn = (s, text) => { const w = words(text); return s.members.filter(m => has(m, w))[0] || (r => (r.length === 1 ? r[0] : null))(s.members.filter(m => m.rel && w.some(x => relation(x) === m.rel))) || null; };
const without = (m, text) => { const n = words(m.name); return String(text).split(/\s+/).filter(o => { const x = words(o).join(''); return !(n.includes(x) || n.some(y => y + 's' === x) || (m.rel && relation(x) === m.rel)); }).join(' ').replace(/^(?:for|to|on|the|my|of) +| +(?:for|to|on|of|my)$/gi, '').trim(); };
function newName(s, item, raw) { // a name nobody has heard before, only when the words make it clear that it is a person
  const ok = n => n.length >= 2 && !/\d/.test(n) && !NOT_NAMES.has(n) && !s.notkin.includes(n) && relation(n) !== 'Friend' && relation(n) !== 'Partner' && !findBudget(s, n) && !s.family?.some(f => words(f.name).includes(n)) && (relation(n) || guessCat(s, [n]) === 'Other'), inItem = words(item);
  for (const m of String(item).matchAll(/([\p{L}\p{M}]+)[’']s(?![\p{L}\p{M}])\s*(\S+)/gu)) { const n = m[1].toLowerCase(); if (ok(n)) return n; } // "vihaan's school fees"
  if (!raw || !PERSONAL.test(inItem.join(' '))) return null;
  for (const m of String(raw).toLowerCase().matchAll(/([\p{L}\p{M}]+) (?:ki|ka|ke|की|का|के)(?= )|\b(?:for|of) (?:my )?([\p{L}\p{M}]+)(?=[ ,.]|$)/gu)) { const n = m[1] || m[2]; if (inItem.includes(n) && !PERSONAL.test(n) && ok(n)) return n; } // "vihaan ki school fees", "school fees for vihaan"
  return null;
}
// Finds the person in an expense and takes the name out of the item. Nothing is saved here. kin: the member, or { name, rel } for a new one.
export function spot(s, i, raw) {
  fix(s); if (i.kin !== undefined || !i.item) return i; const old = memberIn(s, i.item); let kin = old;
  if (!old) { const n = newName(s, i.item, raw); if (!n || s.members.length >= MAX) return { ...i, kin: null }; const rel = relation(n), before = words(i.item).map(relation).find(Boolean); kin = { name: cap(n), rel: rel || before || null }; }
  const item = without(kin, i.item) || 'other', cat = i.cat && i.cat !== 'Other' ? i.cat : guessCat(s, tokens(item).map(t => t.n)); return { ...i, kin, was: i.item, item, cat };
}
export function keep(s, i) { // called when the expense is saved -> { id, isNew }
  if (!i.kin) return null; const had = s.members.find(m => m.id === i.kin.id || same(m.name, i.kin.name)); if (had) return { m: had };
  const m = { id: id(), name: i.kin.name, rel: i.kin.rel, auto: true, was: i.was }; s.members.push(m); return { m, isNew: true };
}
export const tidy = s => { fix(s); s.members = s.members.filter(m => !m.auto || s.entries.some(e => e.member === m.id)); }; // after an undo, a member that only that expense had made goes too
export const forWhom = (s, e, L = 'en') => { const m = e.member && s.members?.find(x => x.id === e.member); return m ? pick(L, ` (for ${m.name})`, ` (${m.name} ke liye)`, ` (${m.name} के लिए)`) : ''; };

/* ---------- replies ---------- */
const spent = (s, m, a = '0000', b = '9999') => s.entries.filter(e => e.member === m.id && e.day >= a && e.day <= b), sum = l => rupees(r2(l.reduce((t, e) => t + e.amount, 0)));
export const totalLine = (s, m, L) => pick(L, `Spent on *${m.name}* so far: *${sum(spent(s, m))}*`, `*${m.name}* par ab tak kharch: *${sum(spent(s, m))}*`, `*${m.name}* पर अब तक खर्च: *${sum(spent(s, m))}*`);
const familyButton = L => btn('memlist', pick(L, 'My family', 'Meri family', 'मेरा परिवार'));
function show(s, m, now, L, range, q) {
  const [a, b] = range ? rangeOf(range, now) : ['0000', '9999'], all = spent(s, m, a, b).filter(e => !q || words(e.item).join(' ').includes(q)).sort((x, y) => (x.day < y.day ? 1 : x.day > y.day ? -1 : y.id.slice(1) - x.id.slice(1))), [c, d] = rangeOf('this_month', now);
  const when = { today: ['today', 'aaj', 'आज'], yesterday: ['yesterday', 'kal', 'कल'], this_week: ['this week', 'is hafte', 'इस हफ़्ते'], last_week: ['last week', 'pichle hafte', 'पिछले हफ़्ते'], this_month: ['this month', 'is mahine', 'इस महीने'], last_month: ['last month', 'pichle mahine', 'पिछले महीने'] }[range];
  const head = `*${m.name}*${when ? ` (${pick(L, ...when)})` : ''}\n`; if (!all.length) return say(head + pick(L, `Nothing spent yet. Type it like "${m.name}'s school fees 10000".`, `Abhi koi kharcha nahi. Aise likhiye: "${m.name} ki school fees 10000".`, `अभी कोई खर्च नहीं। ऐसे लिखें: "${m.name} की स्कूल फीस 10000"।`), { buttons: [familyButton(L)] });
  return say(head + `${pick(L, 'Total spent', 'Kul kharcha', 'कुल खर्च')}: *${sum(all)}*${!range && !q ? `\n${pick(L, 'This month', 'Is mahine', 'इस महीने')}: ${sum(spent(s, m, c, d))}` : ''}\n\n` + all.slice(0, 12).map(e => `${shortDay(e.day)}: ${e.item} · *${rupees(e.amount)}*`).join('\n') + (all.length > 12 ? '\n' + pick(L, `and ${all.length - 12} more. Type "dashboard" to see all.`, `aur ${all.length - 12}. Sab dekhne ke liye "dashboard" likhiye.`, `और ${all.length - 12}। सब देखने के लिए "डैशबोर्ड" लिखें।`) : ''), { buttons: [familyButton(L)] });
}
const askName = (s, L, first) => { s.pending = { type: 'mem_add' }; return say((first ? pick(L, 'You have not added any family members yet.', 'Abhi koi family member nahi joda hai.', 'अभी कोई परिवार सदस्य नहीं जोड़ा है।') + '\n' : '') + pick(L, 'What is their name? For example, Vihaan.', 'Unka naam kya hai? Jaise Vihaan.', 'उनका नाम क्या है? जैसे विहान।'), { buttons: [btn('cancel', pick(L, 'Cancel', 'Cancel', 'रद्द करें'))] }); };
function list(s, now, L) {
  if (!s.members.length) return askName(s, L, true); const [a, b] = rangeOf('this_month', now);
  return say(`*${pick(L, 'Your family', 'Aapki family', 'आपका परिवार')} (${s.members.length})*\n\n` + s.members.map(m => `*${m.name}*: ${sum(spent(s, m))}${pick(L, ` in total, ${sum(spent(s, m, a, b))} this month`, ` kul, is mahine ${sum(spent(s, m, a, b))}`, ` कुल, इस महीने ${sum(spent(s, m, a, b))}`)}`).join('\n') + '\n\n' + pick(L, `To remove someone, type "remove ${s.members[0].name}".`, `Hatane ke liye likhiye "${s.members[0].name} ko hatao".`, `हटाने के लिए लिखें "${s.members[0].name} को हटाओ"।`) + (s.family?.length ? '\n' + pick(L, 'To see people you split bills with, type "connected".', 'Jinke saath bill split karte hain unhe dekhne ke liye "connected" likhiye.', 'जिनके साथ बिल बाँटते हैं उन्हें देखने के लिए "connected" लिखें।') : ''),
    { listTitle: pick(L, 'Choose member', 'Member chuniye', 'सदस्य चुनें'), list: [...s.members.slice(0, 9).map(m => row('mem:' + m.id, m.name, pick(L, `Spent ${sum(spent(s, m))}`, `Kharcha ${sum(spent(s, m))}`, `खर्च ${sum(spent(s, m))}`))), row('memadd', pick(L, '+ Add family member', '+ Naya member', '+ नया सदस्य'))] });
}
function add(s, name, rel, L) {
  s.pending = null; const had = s.members.find(m => same(m.name, name)); if (had) delete had.auto; if (had) return say(pick(L, `${had.name} is already in your family.`, `${had.name} pehle se family me hai.`, `${had.name} पहले से परिवार में है।`), { buttons: [btn('mem:' + had.id, pick(L, 'See spending', 'Kharcha dekho', 'खर्च देखें'))] });
  if (s.members.length >= MAX) return say(pick(L, `You can add up to ${MAX} family members.`, `Zyada se zyada ${MAX} member jod sakte hain.`, `ज़्यादा से ज़्यादा ${MAX} सदस्य जोड़ सकते हैं।`));
  s.notkin = s.notkin.filter(n => n !== name.toLowerCase()); const m = { id: id(), name, rel }; s.members.push(m);
  return say(pick(L, `*${name}* is added to your family. They don't need an account.\nNow type what you spend on them, such as "${name}'s school fees 10000".`, `*${name}* family me jud gaye. Unhe account ki zaroorat nahi.\nAb unka kharcha likhiye, jaise "${name} ki school fees 10000".`, `*${name}* परिवार में जुड़ गए। उन्हें खाते की ज़रूरत नहीं।\nअब उनका खर्च लिखें, जैसे "${name} की स्कूल फीस 10000"।`), { buttons: [familyButton(L)] });
}
const gone = L => say(pick(L, 'That choice is no longer active.', 'Ye option ab active nahi hai.', 'यह विकल्प अब सक्रिय नहीं है।'));

/* ---------- typed messages: { replies }, { text } to read other words instead, or null when the message is not about a family member ---------- */
const FAMILY = /(^| )(family|parivar|parivaar|member|members|परिवार|सदस्य)( |$)/, ADD = /(^| )(add|create|make|new|jodo|jod|joro|banao|bana|जोड़ो|जोड़ो|जोड़ें|बनाओ)( |$)/, LINKED = /(^| )(connected|added|juda|jude|जुड़े|connect|invite|link|split|share|someone|somebody|person|send|email)( |$)/;
const FILLER = /^(add|create|make|new|jodo|jod|joro|banao|bana|please|pls|can|could|you|i|want|to|the|a|an|as|in|into|is|my|mera|meri|mere|our|family|parivar|parivaar|members?|name|named|called|naam|of|with|and|for|ko|me|mein|hai|kar|karo|do|जोड़ो|जोड़ो|जोड़ें|बनाओ|मेरे|मेरा|मेरी|को|में|परिवार|सदस्य|का|नाम|है)$/;
const ASKING = /^(show|see|view|list|check|tell|give|get|let|know|how|much|many|what|is|are|was|did|do|does|i|we|me|my|all|the|a|of|on|for|in|to|from|spent|spend|spending|spends|spendings|expenses?|total|summary|details?|payments?|history|account|fund|so|far|till|now|kharch|kharcha|kharche|kitna|kitne|hua|hue|kiya|ka|ki|ke|ko|pe|par|liye|dikhao|dikha|batao|bata|dekho|sab|saare|abhi|tak|please|pls|today|yesterday|this|last|week|month|aaj|kal|is|pichle|hafte|mahine|का|की|के|पर|लिए|खर्च|खर्चा|कितना|हुआ|किया|दिखाओ|बताओ|कुल|इस|महीने|पिछले|हफ्ते|आज|कल)$/;
const LISTING = /^(family|parivar|parivaar|members?|परिवार|सदस्य|tell|show|give|view|check|see|list|names?|details?|me|my|mera|mere|meri|मेरा|मेरे|मेरी|i|have|has|we|our|you|can|could|please|pls|how|many|much|what|which|who|whom|is|are|am|do|does|the|a|of|in|with|to|all|any|every|people|now|currently|added|spending|expenses?|kharcha|hai|hain|kaun|kon|kitne|sab|saare|sabhi|dikhao|dikha|batao|bata|dekho|ki|ke|ka|mein|कौन|कितने|सभी|सब|दिखाओ|बताओ|है|हैं|में|के|की|का)$/;
export function memberText(s, text, now, L) {
  fix(s); const p = s.pending, w = words(text), t = w.join(' '), one = r => ({ replies: [r] }), num = tokens(text).some(x => x.num !== undefined); if (!w.length || mailIn(text)) return null;
  if (p?.type === 'mem_add' && !num) {
    if (/^(cancel|stop|no|nahi|not now|रद्द|नहीं)$/.test(t)) { s.pending = null; return one(say(pick(L, 'Okay, cancelled.', 'Theek hai, cancel kar diya.', 'ठीक है, रद्द कर दिया।'))); }
    const n = nameOf(text); if (n && w.length <= 6) return one(add(s, n.name, n.rel, L));
  }
  if (p?.type === 'mem_remove' && /^(yes|yes please|yes remove|haan|ha|ok|okay|sure|confirm|हाँ|हां)$/.test(t)) return one(remove(s, p.with, L));
  if (/^(fam_|assign_new|budget_name|rename|item)/.test(p?.type || '') && !FAMILY.test(t)) return null; // that question comes first
  if (!num && !LINKED.test(t) && w.length <= 12 && ADD.test(t) && (FAMILY.test(t) || w.some(relation)) && !/(^| )(budgets?|funds?|goals?|expense|बजट)( |$)/.test(t)) { const n = nameOf(text); return one(n ? add(s, n.name, n.rel, L) : askName(s, L)); }
  if (!num && FAMILY.test(t) && !/(^| )(connected|juda|jude|जुड़े|split|share)( |$)/.test(t) && w.length <= 12 && w.every(x => LISTING.test(x))) return one(list(s, now, L));
  const m = memberIn(s, text); if (!m) return null; const rest = words(without(m, text));
  if (!num && /(^| )(remove|delete|hatao|hata|हटाओ|हटा)( |$)/.test(t) && rest.every(x => /^(remove|delete|hatao|hata|हटाओ|हटा|from|my|the|family|member|please|pls|ko|se|do|को|से|दो|परिवार)$/.test(x))) {
    s.pending = { type: 'mem_remove', with: m.id }; return one(say(pick(L, `Do you want to remove *${m.name}* from your family?\nTheir expenses stay in your list, without the name.`, `Kya *${m.name}* ko family se hatana hai?\nUnke kharche list me rahenge, bas naam hat jayega.`, `क्या *${m.name}* को परिवार से हटाना है?\nउनके खर्च सूची में रहेंगे, बस नाम हट जाएगा।`), { buttons: [btn('memdel', pick(L, 'Yes, remove', 'Haan, hatao', 'हाँ, हटाएँ')), btn('cancel', pick(L, 'No, keep', 'Nahi, rehne do', 'नहीं, रहने दें'))] }));
  }
  if (!num) { // "vihaan", "how much did I spend on vihaan this month", "vihaan school fees"
    const q = rest.filter(x => !ASKING.test(x)).join(' '), asked = rest.length !== rest.filter(x => !ASKING.test(x)).length; if (q ? !spent(s, m).some(e => words(e.item).join(' ').includes(q)) : false) return null;
    return q && !asked && w.length > 5 ? null : one(show(s, m, now, L, rangeIn((...x) => x.some(y => w.includes(y)), t), q));
  }
  // "add 5000 to vihaan", "vihaan ke fund me 500 daalo": an expense for them, unless a budget has that name
  if (!findBudget(s, m.name) && /(^| )(add|put|daalo|dalo|daal|jodo|fund|account|डालो|जोड़ो)( |$)/.test(t) && !/(^| )(budget|move|transfer)( |$)/.test(t)) return { text: `${m.name}'s ${String(without(m, text)).split(/\s+/).filter(o => !/^(add|put|daalo|dalo|daal|jodo|do|in|into|to|for|me|mein|ke|ki|ka|ko|the|my|fund|account|family|डालो|जोड़ो|के|में|को)$/i.test(o)).join(' ')}`.trim() };
  return null;
}
function nameOf(text) { // "add my son vihaan to family" -> { name: 'Vihaan', rel: 'Son' }
  const w = words(text).filter(x => !FILLER.test(x) && !/^\d/.test(x)), rel = w.map(relation).find(Boolean) || null, own = w.filter(x => !relation(x)).slice(0, 3).join(' '), name = clean(cap(own || w.find(relation) || '')); return name ? { name, rel } : null;
}
function remove(s, mid, L) { const m = s.members.find(x => x.id === mid); s.pending = null; if (!m) return gone(L); s.members = s.members.filter(x => x !== m); return say(pick(L, `${m.name} is removed from your family.`, `${m.name} ko family se hata diya.`, `${m.name} को परिवार से हटा दिया।`)); }

export function memberAction(s, k, v, ref, now, L) {
  fix(s); const p = s.pending, one = r => ({ replies: [r] }), m = s.members.find(x => x.id === (v || ref));
  if (k === 'memlist') return one(list(s, now, L)); if (k === 'memadd') return one(askName(s, L)); if (k === 'mem') return one(m ? show(s, m, now, L) : gone(L));
  if (k === 'memdel') return one(p?.type === 'mem_remove' && (!ref || String(p.n) === ref) ? remove(s, p.with, L) : gone(L));
  if (k === 'memno' && m?.auto) { // the name was a shop or something else: the expense gets its words back, and the name is not used again
    s.notkin = [...s.notkin, ...words(m.name)].slice(-100); s.members = s.members.filter(x => x !== m); const es = s.entries.filter(e => e.member === m.id); es.forEach((e, i) => { const { member, ...rest } = e; s.entries[s.entries.indexOf(e)] = { ...rest, item: i === 0 && m.was ? m.was : `${m.name} ${e.item}` }; });
    return one(say(pick(L, `Okay, ${m.name} is not a family member. The expense is still saved.`, `Theek hai, ${m.name} family member nahi hai. Kharcha save hai.`, `ठीक है, ${m.name} परिवार का सदस्य नहीं है। खर्च सेव है।`)));
  }
  return one(gone(L));
}
