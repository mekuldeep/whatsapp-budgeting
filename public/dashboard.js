// The dashboard, opened from the private link in the chat.
import * as E from './engine.js';
import { $, esc, el, move, count, keyed, grow, colorOf, toast, form } from './ui.js';

const now = () => new Date(), day = k => E.fromKey(k).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const newest = l => [...l].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : +b.id.slice(1) - +a.id.slice(1)));
const share = v => Math.max(0, Math.min(1, v.goal ? (v.target ? v.left / v.target : 1) : v.total > 0 ? v.left / v.total : 0));
const leftText = v => (v.goal ? E.rupees(v.left) + ' saved' : v.left < 0 ? E.rupees(-v.left) + ' over' : E.rupees(v.left) + ' left');
function figures(state, month) {
  const views = E.monthViews(state, month), mine = views.filter(v => !v.goal), add = k => Math.round(mine.reduce((s, v) => s + v[k], 0) * 100) / 100;
  return { views, mine, total: add('total'), left: add('left'), ...(({ total, count }) => ({ spent: total, entries: count }))(E.totals(state, month + '-01', month + '-31')) };
}
function strip(box, state, f) {
  keyed(box, f.mine, () => el('<i></i>'), (n, v) => { n.title = `${v.name}: ${leftText(v)}`; n.style.setProperty('--c', colorOf(state, v.name)); n.style.setProperty('--f', Math.max(v.total, 1)); n.classList.toggle('over', v.left < 0); grow(n, '--w', share(v)); });
  box.hidden = !f.mine.length;
}
const headline = (f, current) => (!f.mine.length ? 'No monthly budgets yet' : f.left < 0 ? 'Over budget by' : current ? 'Left to spend this month' : 'Left at the end of the month');

// change(op, data) saves on the server and resolves {result, budgets, entries, transfers}. pdf(query) saves a report as a file, or resolves a problem to show.
export function mountDashboard(box, change, pdf) {
  let state = { budgets: [], entries: [], transfers: [] }, month = E.monthKey(now()), text = '', cat = '', picked = '', shown = 40;
  box.innerHTML = `<div class="dh"><div class="top"><h1>Dashboard</h1><button data-go="-1" aria-label="Previous month">‹</button><span class="mo" aria-live="polite"></span><button data-go="1" aria-label="Next month">›</button></div>
    <p class="sub" data-h></p><div class="sum"></div><div class="strip"></div><div class="figs"><span class="sub">Total budget<b data-f="total" style="color:#fff"></b></span><span class="sub">Spent<b data-f="spent" style="color:#fff"></b></span><span class="sub">Entries<b data-n style="color:#fff"></b></span></div><button class="getpdf" data-pdf="month"></button></div>
    <div class="db"><div class="sec"><h2>Budgets</h2><button data-tr>Transfer budget</button><button class="primary" data-nb>New budget</button></div><div class="bw"></div><p class="empty" data-eb>Create your first budget to see what is left.</p>
    <div class="sec"><h2>Spending by day</h2><span class="sub" data-day></span></div><div class="days"></div><div class="axis"><span></span><span></span><span></span></div>
    <div class="sec"><h2>All entries</h2><button data-pdf="list" hidden></button></div><div class="flt"><input id="q" type="search" placeholder="Search entries" aria-label="Search entries"><select id="fc" aria-label="Filter by budget"></select></div><div id="list"></div><p class="empty" data-ee>No entries match.</p><button data-more hidden>Show more</button></div>`;
  const q = s => box.querySelector(s), cats = () => [...new Set([...state.budgets.map(b => b.name), ...E.CATEGORIES, ...state.entries.map(e => e.cat)])];
  const opts = (l, s) => l.map(c => `<option ${c === s ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const money = v => `<label>Amount in rupees<input id="f-amt" name="amount" type="number" inputmode="decimal" min="0" step="0.01" required value="${v ?? ''}"></label>`;
  const save = async (op, data) => { const r = await change(op, data); state = r; draw(); return r.result; };
  const done = m => toast(m, () => save('undo').catch(e => toast(e.message)));

  function draw(swap) {
    const cur = E.monthKey(now()), f = figures(state, month), first = state.entries.reduce((a, e) => (e.day.slice(0, 7) < a ? e.day.slice(0, 7) : a), cur);
    q('.mo').textContent = `${E.monthName(month)} ${month.slice(0, 4)}`; q('[data-go="-1"]').disabled = month <= first; q('[data-go="1"]').disabled = month >= cur;
    q('[data-h]').textContent = headline(f, month === cur); count(q('.sum'), Math.abs(f.left)); count(q('[data-f=total]'), f.total); count(q('[data-f=spent]'), f.spent); q('[data-n]').textContent = f.entries; strip(q('.strip'), state, f);
    q('[data-tr]').disabled = state.budgets.length < 2; q('[data-eb]').hidden = !!f.views.length;
    keyed(q('.bw'), f.views, v => { const n = el('<div class="br"><span><i class="dotc"></i><b></b></span><span class="amt"><span class="line"></span><small></small></span><button class="link-btn">Edit</button><div class="meter"><i></i></div></div>'); n.querySelector('button').onclick = () => budgetForm(state.budgets.find(b => b.id === v.id)); return n; },
      (n, v) => { n.style.setProperty('--c', colorOf(state, v.name)); n.classList.toggle('over', v.left < 0); n.querySelector('b').textContent = v.name; n.querySelector('button').setAttribute('aria-label', `Edit ${v.name} budget`); n.querySelector('.line').textContent = leftText(v); n.querySelector('small').textContent = v.goal ? (v.target ? `Goal ${E.rupees(v.target)}` : 'Savings goal') : `${E.rupees(v.spent)} of ${E.rupees(v.total)}`; grow(n.querySelector('.meter i'), '--w', share(v) * 100 + '%'); }, { flash: !swap });
    const last = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate(), per = Array.from({ length: last }, (_, i) => { const k = `${month}-${String(i + 1).padStart(2, '0')}`; return { id: String(i), k, n: E.totals(state, k, k).total }; }), top = Math.max(1, ...per.map(p => p.n));
    if (picked && !picked.startsWith(month)) picked = '';
    keyed(q('.days'), per, () => el('<button></button>'), (n, p) => { n.dataset.k = p.k; n.setAttribute('aria-label', `${day(p.k)}: ${E.rupees(p.n)}`); n.setAttribute('aria-pressed', p.k === picked); grow(n, '--h', p.n / top * 100 + '%'); });
    const best = per.reduce((a, b) => (b.n > a.n ? b : a), per[0]), chosen = per.find(p => p.k === picked);
    q('[data-day]').textContent = chosen ? `${day(chosen.k)}: ${E.rupees(chosen.n)}` : best.n ? `Highest: ${day(best.k)}, ${E.rupees(best.n)}` : 'No spending this month';
    [1, Math.ceil(last / 2), last].forEach((d, i) => (box.querySelectorAll('.axis span')[i].textContent = day(`${month}-${String(d).padStart(2, '0')}`)));
    q('#fc').innerHTML = '<option value="">All budgets</option>' + opts(cats(), cat); list();
  }
  const label = b => { const some = [cat, picked && day(picked)].filter(Boolean).join(', '), all = b.dataset.pdf === 'month'; b.textContent = all ? `Download ${E.monthName(month)} PDF` : `Download PDF: ${some}`; return some; };
  async function getPdf(b) {
    const all = b.dataset.pdf === 'month', last = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate(), one = !all && picked; b.disabled = true; b.textContent = 'Making the PDF';
    try { const bad = await pdf({ from: one || month + '-01', to: one || `${month}-${last}`, ...(!all && cat && { name: cat }) }); if (bad) toast(bad); } catch (e) { toast(e.message); } b.disabled = false; if (b.isConnected) draw();
  }
  function list() {
    const l = newest(state.entries.filter(e => e.day.startsWith(picked || month) && (!cat || e.cat === cat) && (!text || `${e.item} ${e.split || ''} ${e.cat} ${e.amount} ${E.PAY[e.pay]?.[0] || ''}`.toLowerCase().includes(text.toLowerCase()))));
    keyed(q('#list'), l.slice(0, shown), e => { const n = el('<div class="er"><small></small><span><span data-i></span><small></small></span><b></b><button class="link-btn">Edit</button></div>'); n.querySelector('button').onclick = () => entryForm(state.entries.find(x => x.id === e.id)); return n; },
      (n, e) => { const s = n.querySelectorAll('small'); s[0].textContent = day(e.day); s[1].textContent = e.cat + (e.pay ? `, ${E.PAY[e.pay][0]}` : '') + (e.source === 'bill' ? ', from a bill' : e.source === 'voice' ? ', by voice' : ''); n.querySelector('[data-i]').textContent = e.item + (e.split || ''); n.querySelector('b').textContent = E.rupees(e.amount); n.querySelector('button').setAttribute('aria-label', `Edit ${e.item}`); });
    const top = q('[data-pdf=month]'), sub = q('[data-pdf=list]'); if (!top.disabled || !/^Making/.test(top.textContent)) { label(top); top.disabled = !state.entries.some(e => e.day.startsWith(month)); } if (!/^Making/.test(sub.textContent) || !sub.disabled) sub.hidden = !label(sub) || !state.entries.some(e => e.day.startsWith(picked || month) && (!cat || e.cat === cat));
    q('[data-ee]').hidden = !!l.length; q('[data-more]').hidden = l.length <= shown;
  }
  const budgetForm = b => form(b ? 'Edit budget' : 'New budget', `<label>Name<input id="f-name" name="name" maxlength="24" required value="${esc(b?.name)}"></label>${money(b?.amount)}${b ? '' : '<label class="chk"><input id="f-goal" type="checkbox" name="goal">This is a savings goal</label>'}`, b ? 'Save changes' : 'Create budget', async f => {
    const r = await save('saveBudget', { id: b?.id, name: f.name.value, amount: f.amount.value, goal: !!f.goal?.checked });
    if (r !== 'ok') return r === 'exists' ? 'You already have a budget with that name.' : 'Enter a name and an amount.'; done(b ? 'Budget saved' : 'Budget created');
  }, b && (async () => { await save('deleteBudget', { id: b.id }); done('Budget deleted'); }));
  const entryForm = e => form('Edit entry', `<label>Item<input id="f-item" name="item" maxlength="80" required value="${esc(e.item)}"></label>${money(e.amount)}<label>Budget<select id="f-cat" name="cat">${opts(cats(), e.cat)}</select></label><label>Paid by<select id="f-pay" name="pay"><option value="">Not set</option>${Object.entries(E.PAY).filter(([k]) => k !== 'card' || e.pay === 'card').map(([k, v]) => `<option value="${k}" ${e.pay === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label><label>Date<input id="f-day" name="day" type="date" required max="${E.dayKey(now())}" value="${e.day}"></label>`, 'Save changes', async f => {
    if (await save('saveEntry', { id: e.id, item: f.item.value, amount: f.amount.value, cat: f.cat.value, day: f.day.value, pay: f.pay.value }) !== 'ok') return 'Enter an amount above zero and a date that is not in the future.'; done('Entry saved');
  }, async () => { await save('deleteEntry', { id: e.id }); done('Entry deleted'); });
  const transferForm = () => { const n = state.budgets.map(b => b.name); form('Transfer budget', `<label>From<select id="f-from" name="from">${opts(n)}</select></label><label>To<select id="f-to" name="to">${opts(n, n.at(-1))}</select></label>${money()}<p class="sub">Only your budgets change. No real money moves.</p>`, 'Transfer', async f => {
    const r = await save('transfer', { from: f.from.value, to: f.to.value, amount: +f.amount.value, month });
    if (r === 'too_much') return `${f.from.value} has only ${E.rupees(E.budgetView(state, E.findBudget(state, f.from.value), month).left)} left.`; if (r !== 'ok') return 'Choose two different budgets and an amount above zero.'; done('Budget transferred');
  }); };
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.go) { const d = E.fromKey(month); month = E.monthKey(new Date(d.getFullYear(), d.getMonth() + +b.dataset.go, 1)); shown = 40; q('.bw')._keys = q('#list')._keys = undefined; q('.bw').replaceChildren(); q('#list').replaceChildren(); draw(true); move(q('.db'), [{ opacity: .2, transform: `translateX(${b.dataset.go * 18}px)` }, { opacity: 1, transform: 'none' }], 320); }
    if (b.dataset.k) { picked = picked === b.dataset.k ? '' : b.dataset.k; draw(); }
    if (b.dataset.pdf) getPdf(b); if ('nb' in b.dataset) budgetForm(); if ('tr' in b.dataset) transferForm(); if ('more' in b.dataset) { shown += 40; list(); }
  });
  q('#q').oninput = e => { text = e.target.value; list(); }; q('#fc').onchange = e => { cat = e.target.value; list(); };
  return s => { state = s; draw(); };
}
