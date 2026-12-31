// The dashboard, opened from the private link in the chat.
import * as E from './engine.js';
import { $, esc, el, move, count, keyed, grow, colorOf, toast, form, hints } from './ui.js';

const now = () => new Date(), day = k => E.fromKey(k).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const newest = l => [...l].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : +b.id.slice(1) - +a.id.slice(1)));
const share = v => Math.max(0, Math.min(1, v.goal ? (v.target ? v.left / v.target : 1) : v.total > 0 ? v.left / v.total : 0));
const leftText = v => (v.goal ? E.rupees(v.left) + ' saved' : v.left < 0 ? E.rupees(-v.left) + ' over' : E.rupees(v.left) + ' left');
function figures(state, month) {
  const views = E.monthViews(state, month), mine = views.filter(v => !v.goal), add = k => Math.round(mine.reduce((s, v) => s + v[k], 0) * 100) / 100;
  return { views, mine, total: add('total'), left: add('left'), ...(({ total, count }) => ({ spent: total, entries: count }))(E.totals(state, month + '-01', month + '-31')) };
}
function strip(box, state, f) {
  keyed(box, f.mine, () => el('<i></i>'), (n, v) => { n._v = v; n.style.setProperty('--c', colorOf(state, v.name)); n.style.setProperty('--f', Math.max(v.total, 1)); n.classList.toggle('over', v.left < 0); grow(n, '--w', share(v)); });
  box.hidden = !f.mine.length;
}
const short = v => (v >= 1e7 ? `₹${+(v / 1e7).toFixed(1)}Cr` : v >= 1e5 ? `₹${+(v / 1e5).toFixed(1)}L` : v >= 1e3 ? `₹${+(v / 1e3).toFixed(1)}K` : `₹${v}`);
const round = v => { const p = 10 ** Math.floor(Math.log10(Math.max(v, 1))); return [1, 2, 4, 5, 10].map(x => x * p).find(x => x >= v); }; // the top of the chart: 1, 2, 4 or 5 and zeros
const sum = l => Math.round(l.reduce((t, e) => t + e.amount, 0) * 100) / 100, entries = n => `${n} ${n === 1 ? 'entry' : 'entries'}`;
const headline = (f, current) => (!f.mine.length ? 'No monthly budgets yet' : f.left < 0 ? 'Over budget by' : current ? 'Left to spend this month' : 'Left at the end of the month');

// change(op, data) saves on the server and resolves {result, budgets, entries, transfers}. pdf(query) saves a report as a file, or resolves a problem to show.
export function mountDashboard(box, change, pdf) {
  let state = { budgets: [], entries: [], transfers: [] }, month = E.monthKey(now()), text = '', cat = '', who = '', how = '', picked = '', shown = 40;
  box.innerHTML = `<div class="dh"><div class="top"><h1>Dashboard</h1><button data-go="-1" aria-label="Previous month">‹</button><span class="mo" aria-live="polite"></span><button data-go="1" aria-label="Next month">›</button></div>
    <p class="sub" data-h></p><div class="sum"></div><div class="strip"></div><div class="figs"><span class="sub">Total budget<b data-f="total" style="color:#fff"></b></span><span class="sub">Spent<b data-f="spent" style="color:#fff"></b></span><span class="sub">Entries<b data-n style="color:#fff"></b></span></div><button class="getpdf" data-pdf="month"></button></div>
    <div class="db"><div class="sec"><h2>Budgets</h2><button data-tr>Transfer budget</button><button class="primary" data-nb>New budget</button></div><div class="bw"></div><p class="empty" data-eb>Create your first budget to see what is left.</p>
    <div class="sec"><h2>Spending</h2><button data-clear hidden>Clear filters</button></div>
    <div class="flt"><label>Family member<select id="fw"></select></label><label>Paid by<select id="fp"></select></label><label>Budget<select id="fc"></select></label><label>Search<input id="q" type="search" placeholder="Item or amount"></label></div>
    <div class="now" aria-live="polite"><b data-t></b><span class="sub" data-day></span></div>
    <div class="plot"><div class="ticks" aria-hidden="true"><span></span><span></span><span>₹0</span></div><div class="days"></div><div class="axis"><span></span><span></span><span></span></div></div>
    <div class="by"><div><h3>By family member</h3><div data-by="who"></div></div><div><h3>By payment method</h3><div data-by="how"></div></div><div><h3>By budget</h3><div data-by="cat"></div></div></div>
    <div class="sec"><h2>Entries</h2><button data-pdf="list" hidden></button></div><div id="list"></div><p class="empty" data-ee>No entries match.</p><button data-more hidden>Show more</button></div>`;
  const q = s => box.querySelector(s), cats = () => [...new Set([...state.budgets.map(b => b.name), ...E.CATEGORIES, ...state.entries.map(e => e.cat)])];
  const opts = (l, s) => l.map(c => `<option ${c === s ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const money = v => `<label>Amount in rupees<input id="f-amt" name="amount" type="number" inputmode="decimal" min="0" step="0.01" required value="${v ?? ''}"></label>`;
  const save = async (op, data) => { const r = await change(op, data); state = r; draw(); return r.result; };
  // Each filter is one question about an entry. A breakdown leaves out its own filter, so the other choices stay visible.
  const NONE = 'none', person = e => (state.members?.some(m => m.id === e.member) ? e.member : NONE), named = { who: k => (k === NONE ? 'No family member' : state.members.find(m => m.id === k)?.name || ''), how: k => (k === NONE ? 'Not set' : E.PAY[k][0]), cat: k => k }, keyOf = { who: person, how: e => e.pay || NONE, cat: e => e.cat };
  const chosen = { who: () => who, how: () => how, cat: () => cat }, hit = e => !text || `${e.item} ${e.split || ''} ${e.cat} ${e.amount} ${E.PAY[e.pay]?.[0] || ''}`.toLowerCase().includes(text.toLowerCase());
  const found = (skip, anyDay) => state.entries.filter(e => e.day.startsWith((!anyDay && picked) || month) && hit(e) && ['who', 'how', 'cat'].every(k => k === skip || !chosen[k]() || keyOf[k](e) === chosen[k]()));
  const filters = () => ['who', 'how', 'cat'].map(k => chosen[k]() && named[k](chosen[k]())).concat(picked && day(picked)).filter(Boolean);
  const done = m => toast(m, () => save('undo').catch(e => toast(e.message)));

  function draw(swap) {
    const cur = E.monthKey(now()), f = figures(state, month), first = state.entries.reduce((a, e) => (e.day.slice(0, 7) < a ? e.day.slice(0, 7) : a), cur);
    q('.mo').textContent = `${E.monthName(month)} ${month.slice(0, 4)}`; q('[data-go="-1"]').disabled = month <= first; q('[data-go="1"]').disabled = month >= cur;
    q('[data-h]').textContent = headline(f, month === cur); count(q('.sum'), Math.abs(f.left)); count(q('[data-f=total]'), f.total); count(q('[data-f=spent]'), f.spent); q('[data-n]').textContent = f.entries; strip(q('.strip'), state, f);
    q('[data-tr]').disabled = state.budgets.length < 2; q('[data-eb]').hidden = !!f.views.length;
    keyed(q('.bw'), f.views, v => { const n = el('<div class="br"><span><i class="dotc"></i><b></b></span><span class="amt"><span class="line"></span><small></small></span><button class="link-btn">Edit</button><div class="meter"><i></i></div></div>'); n.querySelector('button').onclick = () => budgetForm(state.budgets.find(b => b.id === v.id)); return n; },
      (n, v) => { n.style.setProperty('--c', colorOf(state, v.name)); n.classList.toggle('over', v.left < 0); n.querySelector('b').textContent = v.name; n.querySelector('button').setAttribute('aria-label', `Edit ${v.name} budget`); n.querySelector('.line').textContent = leftText(v); n.querySelector('small').textContent = v.goal ? (v.target ? `Goal ${E.rupees(v.target)}` : 'Savings goal') : `${E.rupees(v.spent)} of ${E.rupees(v.total)}`; grow(n.querySelector('.meter i'), '--w', share(v) * 100 + '%'); }, { flash: !swap });
    const last = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate(), _ = picked && !picked.startsWith(month) && (picked = ''), all = found('', true), per = Array.from({ length: last }, (_, i) => { const k = `${month}-${String(i + 1).padStart(2, '0')}`, l = all.filter(e => e.day === k); return { id: String(i), k, l, n: sum(l) }; }), top = round(Math.max(1, ...per.map(p => p.n)));
    keyed(q('.days'), per, () => el('<button></button>'), (n, p) => { n._p = { ...p, high: p.n / top }; n.dataset.k = p.k; n.setAttribute('aria-label', `${day(p.k)}: ${E.rupees(p.n)}, ${entries(p.l.length)}`); n.setAttribute('aria-pressed', p.k === picked); grow(n, '--h', p.n / top * 100 + '%'); });
    const t = box.querySelectorAll('.ticks span'); t[0].textContent = per.some(p => p.n) ? short(top) : ''; t[1].textContent = per.some(p => p.n) ? short(top / 2) : '';
    [1, Math.ceil(last / 2), last].forEach((d, i) => (box.querySelectorAll('.axis span')[i].textContent = day(`${month}-${String(d).padStart(2, '0')}`)));
    for (const k of ['who', 'how', 'cat']) {
      const l = found(k), whole = sum(l), by = new Map(); for (const e of l) by.set(keyOf[k](e), [...(by.get(keyOf[k](e)) || []), e]); if (chosen[k]() && !by.has(chosen[k]())) by.set(chosen[k](), []);
      const rows = [...by].map(([id, x]) => ({ id, n: sum(x), c: x.length, part: whole ? sum(x) / whole : 0 })).sort((a, b) => b.n - a.n), most = Math.max(1, ...rows.map(x => x.n)), into = q(`[data-by=${k}]`);
      into.toggleAttribute('data-some', !!chosen[k]()); into.parentElement.hidden = !rows.length || (k === 'who' && !state.members?.length);
      keyed(into, rows, () => el('<button class="bk"><span></span><b></b><i></i></button>'), (n, x) => { n._b = { ...x, name: named[k](x.id) }; n.dataset.k2 = k; n.dataset.id = x.id; n.setAttribute('aria-pressed', x.id === chosen[k]()); n.setAttribute('aria-label', `${n._b.name}: ${E.rupees(x.n)}, ${Math.round(x.part * 100)} percent, ${entries(x.c)}`); n.children[0].textContent = n._b.name; n.children[1].textContent = E.rupees(x.n); if (k === 'cat') n.style.setProperty('--c', colorOf(state, x.id)); grow(n, '--w', x.n / most * 100 + '%'); });
    }
    const pick = (id, none, list) => { q(id).innerHTML = `<option value="">${none}</option>` + list.map(([k, n, on]) => `<option value="${esc(k)}" ${on ? 'selected' : ''}>${esc(n)}</option>`).join(''); };
    pick('#fw', 'Everyone', [...(state.members || []).map(m => [m.id, m.name, m.id === who]), ...(state.members?.length ? [[NONE, 'No family member', who === NONE]] : [])]); q('#fw').disabled = !state.members?.length;
    pick('#fp', 'All payments', [...Object.keys(E.PAY).filter(k => k !== 'card' || how === 'card' || state.entries.some(e => e.pay === 'card')).map(k => [k, E.PAY[k][0], k === how]), [NONE, 'Not set', how === NONE]]);
    pick('#fc', 'All budgets', cats().map(c => [c, c, c === cat])); for (const [id, v] of [['#fw', who], ['#fp', how], ['#fc', cat], ['#q', text]]) q(id).classList.toggle('on', !!v);
    const sel = found(), best = per.reduce((a, b) => (b.n > a.n ? b : a), per[0]); count(q('[data-t]'), sum(sel)); q('[data-clear]').hidden = !filters().length && !text;
    q('[data-day]').textContent = [entries(sel.length), ...filters(), text && `“${text}”`, !picked && best.n && `highest on ${day(best.k)}`].filter(Boolean).join(', '); list();
  }
  const label = b => { const some = filters().join(', '), all = b.dataset.pdf === 'month'; b.textContent = all ? `Download ${E.monthName(month)} PDF` : `Download PDF: ${some}`; return some; };
  async function getPdf(b) {
    const all = b.dataset.pdf === 'month', last = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate(), one = !all && picked; b.disabled = true; b.textContent = 'Making the PDF';
    try { const bad = await pdf({ from: one || month + '-01', to: one || `${month}-${last}`, ...(!all && { ...(cat && { name: cat }), ...(how && { pay: how }), ...(who && { member: who }) }) }); if (bad) toast(bad); } catch (e) { toast(e.message); } b.disabled = false; if (b.isConnected) draw();
  }
  function list() {
    const l = newest(found());
    keyed(q('#list'), l.slice(0, shown), e => { const n = el('<div class="er"><small></small><span><span data-i></span><small></small></span><b></b><button class="link-btn">Edit</button></div>'); n.querySelector('button').onclick = () => entryForm(state.entries.find(x => x.id === e.id)); return n; },
      (n, e) => { const s = n.querySelectorAll('small'); s[0].textContent = day(e.day); s[1].textContent = e.cat + (e.pay ? `, ${E.PAY[e.pay][0]}` : '') + (e.source === 'bill' ? ', from a bill' : e.source === 'voice' ? ', by voice' : ''); n.querySelector('[data-i]').textContent = e.item + (e.split || ''); n.querySelector('b').textContent = E.rupees(e.amount); n.querySelector('button').setAttribute('aria-label', `Edit ${e.item}`); });
    const top = q('[data-pdf=month]'), sub = q('[data-pdf=list]'); if (!top.disabled || !/^Making/.test(top.textContent)) { label(top); top.disabled = !state.entries.some(e => e.day.startsWith(month)); } if (!/^Making/.test(sub.textContent) || !sub.disabled) sub.hidden = !label(sub) || !l.length;
    q('[data-ee]').hidden = !!l.length; q('[data-more]').hidden = l.length <= shown;
  }
  const budgetForm = b => form(b ? 'Edit budget' : 'New budget', `<label>Name<input id="f-name" name="name" maxlength="24" required value="${esc(b?.name)}"></label>${money(b?.amount)}${b ? '' : '<label class="chk"><input id="f-goal" type="checkbox" name="goal">This is a savings goal</label>'}`, b ? 'Save changes' : 'Create budget', async f => {
    const r = await save('saveBudget', { id: b?.id, name: f.name.value, amount: f.amount.value, goal: !!f.goal?.checked });
    if (r !== 'ok') return r === 'exists' ? 'You already have a budget with that name.' : 'Enter a name and an amount.'; done(b ? 'Budget saved' : 'Budget created');
  }, b && (async () => { await save('deleteBudget', { id: b.id }); done('Budget deleted'); }));
  const entryForm = e => form('Edit entry', `<label>Item<input id="f-item" name="item" maxlength="80" required value="${esc(e.item)}"></label>${money(e.amount)}<label>Budget<select id="f-cat" name="cat">${opts(cats(), e.cat)}</select></label><label>Paid by<select id="f-pay" name="pay"><option value="">Not set</option>${Object.entries(E.PAY).filter(([k]) => k !== 'card' || e.pay === 'card').map(([k, v]) => `<option value="${k}" ${e.pay === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>${state.members?.length ? `<label>Family member<select id="f-who" name="member"><option value="">No family member</option>${state.members.map(m => `<option value="${esc(m.id)}" ${m.id === e.member ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : ''}<label>Date<input id="f-day" name="day" type="date" required max="${E.dayKey(now())}" value="${e.day}"></label>`, 'Save changes', async f => {
    if (await save('saveEntry', { id: e.id, item: f.item.value, amount: f.amount.value, cat: f.cat.value, day: f.day.value, pay: f.pay.value, ...(f.member && { member: f.member.value }) }) !== 'ok') return 'Enter an amount above zero and a date that is not in the future.'; done('Entry saved');
  }, async () => { await save('deleteEntry', { id: e.id }); done('Entry deleted'); });
  const transferForm = () => { const n = state.budgets.map(b => b.name); form('Transfer budget', `<label>From<select id="f-from" name="from">${opts(n)}</select></label><label>To<select id="f-to" name="to">${opts(n, n.at(-1))}</select></label>${money()}<p class="sub">Only your budgets change. No real money moves.</p>`, 'Transfer', async f => {
    const r = await save('transfer', { from: f.from.value, to: f.to.value, amount: +f.amount.value, month });
    if (r === 'too_much') return `${f.from.value} has only ${E.rupees(E.budgetView(state, E.findBudget(state, f.from.value), month).left)} left.`; if (r !== 'ok') return 'Choose two different budgets and an amount above zero.'; done('Budget transferred');
  }); };
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.go) { const d = E.fromKey(month); month = E.monthKey(new Date(d.getFullYear(), d.getMonth() + +b.dataset.go, 1)); shown = 40; q('.bw')._keys = q('#list')._keys = undefined; q('.bw').replaceChildren(); q('#list').replaceChildren(); draw(true); move(q('.db'), [{ opacity: .2, transform: `translateX(${b.dataset.go * 18}px)` }, { opacity: 1, transform: 'none' }], 320); }
    if (b.dataset.k2) { const v = b.dataset.id, k = b.dataset.k2, x = chosen[k]() === v ? '' : v; if (k === 'who') who = x; else if (k === 'how') how = x; else cat = x; shown = 40; draw(); }
    if ('clear' in b.dataset) { who = how = cat = picked = text = q('#q').value = ''; shown = 40; draw(); }
    if (b.dataset.k) { picked = picked === b.dataset.k ? '' : b.dataset.k; draw(); }
    if (b.dataset.pdf) getPdf(b); if ('nb' in b.dataset) budgetForm(); if ('tr' in b.dataset) transferForm(); if ('more' in b.dataset) { shown += 40; list(); }
  });
  q('#q').oninput = e => { text = e.target.value.trim(); shown = 40; draw(); }; for (const [id, set] of [['#fw', v => (who = v)], ['#fp', v => (how = v)], ['#fc', v => (cat = v)]]) q(id).onchange = e => { set(e.target.value); shown = 40; draw(); };
  hints(box, '.days button, .bk, .strip i', n => {
    if (n._p) { const p = n._p, l = [...p.l].sort((a, b) => b.amount - a.amount); return { value: E.rupees(p.n), high: p.high, label: `${day(p.k)}, ${entries(l.length)}`, more: [...l.slice(0, 3).map(e => `${e.item}: ${E.rupees(e.amount)}`), ...(l.length > 3 ? [`and ${l.length - 3} more`] : [])] }; }
    if (n._b) return { value: E.rupees(n._b.n), label: n._b.name, more: [`${Math.round(n._b.part * 100)}% of this spending, ${entries(n._b.c)}`] };
    return { value: leftText(n._v), label: n._v.name, more: [`${E.rupees(n._v.spent)} spent of ${E.rupees(n._v.total)}`] };
  });
  return s => { state = s; draw(); };
}
