// PDF reports: understands "send my December report" or "UPI expenses PDF", and collects the numbers. src/report/pdf.js draws the page.
import { tokens, plain, same, cap, pick, say, rupees, dayKey, monthKey, fromKey, rangeOf, totals, monthViews, findBudget, CATEGORIES, PAY, namedBudgets } from './engine.js';
import { splitWith } from './family.js';
import { forWhom } from './members.js';

const FILE = /(^| )(pdfs?|statement|export|download|excel|xlsx?|csv|spreadsheet|पीडीएफ)( |$)/, REPORT = /(^| )(report|रिपोर्ट)( |$)/;
const ASKS = /(^| )(send|share|get|give|make|create|generate|need|want|full|monthly|bhejo|bhej|chahiye|banao|भेजो|चाहिए|बनाओ)( |$)/;
const MONTHS = ['jan(?:uary)?|जनवरी', 'feb(?:ruary)?|फरवरी|फ़रवरी', 'mar(?:ch)?|मार्च', 'apr(?:il)?|अप्रैल', 'may|मई', 'june?|जून', 'july?|जुलाई', 'aug(?:ust)?|अगस्त', 'sep(?:t|tember)?|सितंबर|सितम्बर', 'oct(?:ober)?|अक्टूबर', 'nov(?:ember)?|नवंबर|नवम्बर', 'dec(?:ember)?|दिसंबर|दिसम्बर'];
const p2 = n => String(n).padStart(2, '0'), last = m => { const d = fromKey(m); return dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }, month = m => ({ from: m + '-01', to: last(m) });
const back = (now, n) => monthKey(new Date(now.getFullYear(), now.getMonth() - n, 1));

export function reportIn(state, text, now, pay) { // -> { intent: 'report', from, to, pay, name } or null
  const t = plain(text), i = MONTHS.findIndex(m => new RegExp(`(^| )(?:${m})( |$)`).test(t) && !/(^| )may (i|we|you)( |$)/.test(t)); if (!(FILE.test(t) || (REPORT.test(t) && (ASKS.test(t) || i >= 0)))) return null;
  const year = t.match(/(^| )(20\d\d)( |$)/)?.[2], many = t.match(/(^| )(?:last|past|previous|pichle) (\d{1,2}) (?:months?|mahine)( |$)/)?.[2];
  if (tokens(text).some(x => x.num !== undefined && String(x.num) !== year && String(x.num) !== many)) return null; // "pdf printout 50" is an expense
  let r = month(monthKey(now)); const has = w => new RegExp(`(^| )(?:${w})( |$)`).test(t), named = n => rangeOf(n, now);
  if (i >= 0) r = month(`${year || (i > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear())}-${p2(i + 1)}`);
  else if (many) r = { from: back(now, Math.min(Math.max(+many, 1), 24) - 1) + '-01', to: last(monthKey(now)) };
  else if (year || has('this year|is saal')) { const y = year || now.getFullYear(); r = { from: `${y}-01-01`, to: `${y}-12-31` }; }
  else if (has('last month|pichle mahine|previous month|पिछले महीने')) r = month(back(now, 1));
  else if (has('last week|pichle hafte|पिछले हफ्ते')) [r.from, r.to] = named('last_week'); else if (has('week|weekly|hafte|हफ्ते')) [r.from, r.to] = named('this_week');
  else if (has('today|aaj|आज')) [r.from, r.to] = named('today'); else if (has('yesterday|kal|कल')) [r.from, r.to] = named('yesterday');
  else if (has('all time|everything|till now|ab tak|sab kuch|अब तक')) r = { from: '0000-01-01', to: '9999-12-31' };
  const name = namedBudgets(state, tokens(text))[0]?.b.name || CATEGORIES.find(c => c !== 'Other' && has(c.toLowerCase())) || null;
  return { intent: 'report', ...r, pay: pay || null, name, other: has('excel|xlsx?|csv|spreadsheet') };
}
const day = (k, o) => fromKey(k).toLocaleDateString('en-IN', o), LONG = { day: 'numeric', month: 'short', year: 'numeric' };
const wholeMonth = q => q.from.slice(0, 7) === q.to.slice(0, 7) && q.from.endsWith('-01') && q.to === last(q.from.slice(0, 7));
function period(q) {
  if (q.from < '1000') return 'All expenses'; if (wholeMonth(q)) return day(q.from, { month: 'long', year: 'numeric' }); if (q.from === q.to) return day(q.from, { day: 'numeric', month: 'long', year: 'numeric' });
  if (q.from.endsWith('-01-01') && q.to.endsWith('-12-31')) return `Year ${q.from.slice(0, 4)}`; return `${day(q.from, LONG)} to ${day(q.to, LONG)}`;
}
export function cleanReport(x) { // what a browser asked for
  const d = v => (/^\d{4}-\d\d-\d\d$/.test(v || '') ? v : null); if (!d(x.from) || !d(x.to) || x.from > x.to) return null;
  return { from: x.from, to: x.to, pay: x.pay === 'none' || Object.hasOwn(PAY, x.pay || '') ? x.pay : null, name: x.name ? String(x.name).slice(0, 60) : null, member: /^(none|m[0-9a-f]{10})$/.test(x.member || '') ? x.member : null };
}
const MAX_ROWS = 1000;
export function reportData(state, q, now) {
  const person = q.member && state.members?.find(m => m.id === q.member), unset = q.pay === 'none', some = !!q.member || unset, isFor = e => state.members?.some(m => m.id === e.member);
  if (some) { state = { ...state, entries: state.entries.filter(e => (!unset || !e.pay) && (!q.member || (q.member === 'none' ? !isFor(e) : e.member === q.member))) }; if (unset) q = { ...q, pay: null }; } // money left in budgets would be wrong for a part of the entries
  const t = totals(state, q.from, q.to, q.name, q.pay), inRange = state.entries.filter(e => e.day >= q.from && e.day <= q.to && (!q.name || same(e.cat, q.name)) && (!q.pay || (q.pay === 'card' ? ['card', 'credit', 'debit'].includes(e.pay) : e.pay === q.pay)));
  const list = inRange.sort((a, b) => (a.day > b.day ? 1 : a.day < b.day ? -1 : a.id.slice(1) - b.id.slice(1))), views = wholeMonth(q) && !q.pay && !some ? monthViews(state, q.from.slice(0, 7)).filter(v => !q.name || same(v.name, q.name)) : [], plainOnes = views.filter(v => !v.goal);
  const who = person ? person.name : q.member === 'none' ? 'No family member' : q.member ? 'Removed member' : null, how = unset ? 'No payment method' : q.pay && PAY[q.pay][0], title = [who, q.name && cap(q.name), how].filter(Boolean).join(', '), whole = !q.name && !q.pay && !some;
  return {
    period: period(q), title, made: day(dayKey(now), LONG), total: t.total, count: t.count, left: plainOnes.length ? plainOnes.reduce((s, v) => s + v.left, 0) : null,
    budgets: views.map(v => ({ name: v.name, goal: v.goal, spent: v.spent, total: v.goal ? v.target : v.total, left: v.left })),
    spending: t.by.filter(([c]) => !views.some(v => same(v.name, c))), pay: q.pay && q.pay !== 'card' ? [] : t.how.map(([k, v]) => [k ? PAY[k][0] : 'Not set', v]),
    family: whole ? (state.family || []).filter(f => f.status === 'active' && f.bal).map(f => ({ name: f.name, bal: f.bal })) : [],
    rows: list.slice(-MAX_ROWS).map(e => ({ day: day(e.day, { day: 'numeric', month: 'short' }), item: e.item.charAt(0).toUpperCase() + e.item.slice(1) + forWhom(state, e) + splitWith(state, e), cat: e.cat, pay: e.pay ? PAY[e.pay][0] : '', amount: e.amount })), skipped: Math.max(0, list.length - MAX_ROWS),
    file: ['Hisaab', who, q.name, how, period(q).replace(/^All expenses$/, 'All')].filter(Boolean).join(' ').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') + '.pdf',
  };
}
export function reportReply(state, it, now, L) { // the caption already answers the question, so the file is often not even needed
  const q = { from: it.from, to: it.to, pay: it.pay || null, name: it.name ? findBudget(state, it.name)?.name || CATEGORIES.find(c => same(c, it.name)) || null : null }, d = reportData(state, q, now), what = [d.title, d.period].filter(Boolean).join(', ');
  if (!d.count) return say(pick(L, `There are no expenses for ${what}, so there is nothing to put in a PDF.`, `${what} me koi kharcha nahi hai, isliye PDF nahi banayi.`, `${what} में कोई खर्च नहीं है, इसलिए PDF नहीं बनाई।`));
  const over = d.budgets.filter(b => !b.goal && b.left < 0), more = over.slice(0, 3).map(b => pick(L, `${b.name} is ${rupees(-b.left)} over budget.`, `${b.name} budget se ${rupees(-b.left)} zyada.`, `${b.name} बजट से ${rupees(-b.left)} ज़्यादा।`));
  const fine = !over.length && d.left > 0 ? [pick(L, `${rupees(d.left)} is left in your budgets.`, `Budgets me ${rupees(d.left)} bacha hai.`, `बजट में ${rupees(d.left)} बचे हैं।`)] : [];
  return say([`*${what}*`, `${pick(L, 'Total spent', 'Kul kharcha', 'कुल खर्च')}: *${rupees(d.total)}* (${d.count} ${pick(L, d.count === 1 ? 'expense' : 'expenses', 'kharche', 'खर्च')})`, ...more, ...fine, ...(it.other ? ['', pick(L, 'I can make PDF files only for now.', 'Abhi main sirf PDF bana sakta hoon.', 'अभी मैं सिर्फ़ PDF बना सकता हूँ।')] : [])].join('\n'), { file: { name: d.file, q } });
}
// "Get PDF" under a monthly summary. The month is in the button, so an old button still means the same month.
export const reportButton = (m, name, pay, L) => { const id = `pdf:${m}|${pay || ''}|${name || ''}`; return id.length <= 52 ? { id, title: pick(L, 'Get PDF', 'PDF bhejo', 'PDF भेजें') } : null; };
export const fromButton = v => { const [m, pay, name] = String(v).split('|'); return /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? { ...month(m), pay: Object.hasOwn(PAY, pay || '') ? pay : null, name: name || null } : null; };
export const rangeForAI = (r, now) => { if (r === 'all') return { from: '0000-01-01', to: '9999-12-31' }; if (!r || r === 'this_month') return month(monthKey(now)); if (r === 'last_month') return month(back(now, 1)); const [from, to] = rangeOf(r, now); return { from, to }; };
