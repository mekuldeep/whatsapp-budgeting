import * as E from '/engine.js';
const $ = i => document.getElementById(i), now = () => new Date();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The link's secret sits after "#", so it is never sent in an address or kept in server logs.
// This tab remembers it, so a refresh works until the link expires.
let token = decodeURIComponent(location.hash.slice(1));
try { if (token) sessionStorage.setItem('link', token); else token = sessionStorage.getItem('link') || ''; } catch { /* storage is off: the link still works until a refresh */ }
let state = null, expires = 0, month = E.monthKey(now()), shown = 40, q = '', fcat = '';
history.replaceState(null, '', location.pathname);

async function api(body) {
  let r; try { r = await fetch('/api/dashboard', { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); } catch { throw new Error('No connection. Please try again.'); }
  const j = await r.json().catch(() => ({})); if (r.status === 401) closed(j.error); if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.'); return j;
}
function closed(m) { state = null; if ($('dlg').open) $('dlg').close(); $('toast').hidden = true; $('dash').innerHTML = `<div class="hero"><div class="in"><h1>This link has expired</h1><p style="margin-top:8px">${esc(m || 'Type "dashboard" in the chat to get a new one.')}</p></div></div>`; }
async function change(op, data) { const r = await api({ op, data }); state = r; return r.result; }

const cats = () => [...new Set([...state.budgets.map(b => b.name), ...E.CATEGORIES, ...state.entries.map(e => e.cat)])];
function drawDash() {
  if (!state) return;
  const v = E.monthViews(state, month), mb = v.filter(x => !x.goal), t = E.totals(state, month + '-01', month + '-31'), total = mb.reduce((s, x) => s + x.total, 0), left = mb.reduce((s, x) => s + x.left, 0), cur = month === E.monthKey(now());
  const first = E.monthKey(new Date(state.entries.reduce((a, e) => (e.day < a ? e.day : a), E.dayKey(now())) + 'T00:00'));
  const wk = [[1, 7], [8, 14], [15, 21], [22, 31]].map(([a, b]) => { const end = Math.min(b, new Date(+month.slice(0, 4), +month.slice(5), 0).getDate()), p = n => month + '-' + String(n).padStart(2, '0'); return [`${a}–${end} ${E.monthName(month).slice(0, 3)}`, E.totals(state, p(a), p(end)).total]; }), mx = Math.max(1, ...wk.map(w => w[1]));
  $('dash').innerHTML = `<div class="hero"><div class="in"><nav><button id="prev" aria-label="Previous month" ${month <= first ? 'disabled' : ''}>←</button><b>${esc(E.monthName(month))} ${month.slice(0, 4)}</b><button id="next" aria-label="Next month" ${cur ? 'disabled' : ''}>→</button></nav>
  <p>${!mb.length ? 'No monthly budgets yet' : left < 0 ? 'Over budget by' : cur ? 'Left to spend this month' : 'Left at the end of the month'}</p><div class="big">${E.rupees(Math.abs(left))}</div>
  <div class="nums"><div>Total budget<b>${E.rupees(total)}</b></div><div>Spent<b>${E.rupees(t.total)}</b></div><div>Entries<b>${t.count}</b></div></div></div></div>
  <div class="in" style="padding-top:0"><div class="hd"><h2>Budgets</h2><button id="tr" ${state.budgets.length ? '' : 'disabled'}>Transfer budget</button><button id="nb" class="main">New budget</button></div>
  ${v.map(x => { const p = x.goal ? (x.target ? x.left / x.target : 1) : x.total > 0 ? x.spent / x.total : x.spent ? 1 : 0; return `<div class="bud ${x.left < 0 ? 'bad' : ''}"><b>${esc(x.name)}</b><div class="bar"><i style="width:${Math.max(0, Math.min(100, p * 100))}%"></i></div><p><b>${E.rupees(Math.abs(x.left))} ${x.goal ? 'saved' : x.left < 0 ? 'over' : 'left'}</b><small>${x.goal ? (x.target ? `Goal ${E.rupees(x.target)}` : 'Savings goal') : `${E.rupees(x.spent)} of ${E.rupees(x.total)}`}</small></p><button class="link" data-b="${x.id}" aria-label="Edit ${esc(x.name)} budget">Edit</button></div>`; }).join('') || '<p>Create your first budget to see what is left.</p>'}
  <div class="hd"><h2>Spending by week</h2></div>${wk.map(([a, n]) => `<div class="wk"><span>${a}</span><div class="bar"><i style="width:${n / mx * 100}%"></i></div><span>${E.rupees(n)}</span></div>`).join('')}
  <div class="hd"><h2>All entries</h2></div><div class="flt"><input id="q" type="search" placeholder="Search entries" aria-label="Search entries" value="${esc(q)}"><select id="fc" aria-label="Filter by budget"><option value="">All budgets</option>${cats().map(c => `<option ${c === fcat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div><div id="list"></div></div>`;
  drawList();
}
function drawList() {
  const l = state.entries.filter(e => e.day.startsWith(month) && (!fcat || e.cat === fcat) && (!q || (e.item + ' ' + e.cat + ' ' + e.amount).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : +b.id.slice(1) - +a.id.slice(1)));
  $('list').innerHTML = l.slice(0, shown).map(e => `<div class="ent"><small>${E.fromKey(e.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</small><div>${esc(e.item)}<small>${esc(e.cat)}${e.source === 'bill' ? ' · from a bill' : e.source === 'voice' ? ' · by voice' : ''}</small></div><b>${E.rupees(e.amount)}</b><button class="link" data-e="${e.id}" aria-label="Edit ${esc(e.item)}">Edit</button></div>`).join('') + (l.length > shown ? '<button id="moreE" style="margin-top:12px">Show more</button>' : '') || '<p>No entries match.</p>';
}
$('dash').oninput = e => { if (e.target.id === 'q') { q = e.target.value; drawList(); } if (e.target.id === 'fc') { fcat = e.target.value; drawList(); } };
$('dash').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'prev') { month = E.prevMonth(month); drawDash(); } if (b.id === 'next') { const d = E.fromKey(month); month = E.monthKey(new Date(d.getFullYear(), d.getMonth() + 1, 1)); drawDash(); }
  if (b.id === 'moreE') { shown += 40; drawList(); }
  if (b.id === 'nb') budgetForm(); if (b.dataset.b) budgetForm(state.budgets.find(x => x.id === b.dataset.b));
  if (b.id === 'tr') transferForm(); if (b.dataset.e) entryForm(state.entries.find(x => x.id === b.dataset.e));
};
function form(title, body, ok, onOk, del) {
  $('dlg').innerHTML = `<form><h2>${esc(title)}</h2>${body}<p class="err" role="alert"></p><footer>${del ? '<button type="button" data-d class="link">Delete</button>' : ''}<button type="button" data-c>Cancel</button><button class="main">${ok}</button></footer></form>`;
  const f = $('dlg').firstChild, main = f.querySelector('.main');
  const run = async (work, good) => { main.disabled = true; try { const bad = await work(); if (bad) f.querySelector('.err').textContent = bad; else { $('dlg').close(); drawDash(); toast(good); } } catch (e) { f.querySelector('.err').textContent = e.message; } main.disabled = false; };
  f.onsubmit = e => { e.preventDefault(); run(() => onOk(f.elements), ok === 'Transfer' ? 'Budget transferred' : 'Saved'); };
  f.querySelector('[data-c]').onclick = () => $('dlg').close(); if (del) f.querySelector('[data-d]').onclick = () => run(del, 'Deleted');
  $('dlg').showModal();
}
let tt; function toast(m) { const t = $('toast'); t.innerHTML = `<span>${esc(m)}</span><button>Undo</button>`; t.hidden = false; t.lastChild.onclick = async () => { t.hidden = true; try { await change('undo'); drawDash(); } catch {} }; clearTimeout(tt); tt = setTimeout(() => (t.hidden = true), 7000); }
const opts = (l, s) => l.map(c => `<option ${c === s ? 'selected' : ''}>${esc(c)}</option>`).join('');
const money = (id, v = '') => `<label>Amount in rupees<input id="${id}" name="amount" type="number" inputmode="decimal" min="0" step="0.01" required value="${v}"></label>`;
const budgetForm = b => form(b ? 'Edit budget' : 'New budget', `<label>Name<input id="f-name" name="name" maxlength="24" required value="${esc(b?.name)}"></label>${money('f-amt', b?.amount)}${b ? '' : '<label class="chk"><input id="f-goal" type="checkbox" name="goal">This is a savings goal</label>'}`, 'Save', async f => {
  const r = await change('saveBudget', { id: b?.id, name: f.name.value, amount: f.amount.value, goal: !!f.goal?.checked });
  return r === 'ok' ? '' : r === 'exists' ? 'You already have a budget with that name.' : 'Enter a name and an amount.';
}, b && (async () => { await change('deleteBudget', { id: b.id }); }));
const entryForm = e => form('Edit entry', `<label>Item<input id="f-item" name="item" maxlength="80" required value="${esc(e.item)}"></label>${money('f-amt', e.amount)}<label>Budget<select id="f-cat" name="cat">${opts(cats(), e.cat)}</select></label><label>Date<input id="f-day" name="day" type="date" required max="${E.dayKey(now())}" value="${e.day}"></label>`, 'Save', async f =>
  (await change('saveEntry', { id: e.id, item: f.item.value, amount: f.amount.value, cat: f.cat.value, day: f.day.value })) === 'ok' ? '' : 'Enter an amount above zero and a date that is not in the future.', async () => { await change('deleteEntry', { id: e.id }); });
const transferForm = () => { const n = state.budgets.map(b => b.name); form('Transfer budget', `<label>From<select id="f-from" name="from">${opts(n)}</select></label><label>To<select id="f-to" name="to">${opts(n, n.at(-1))}</select></label>${money('f-amt')}<p style="margin-bottom:12px">Only your budgets change. No real money moves.</p>`, 'Transfer', async f => {
  const r = await change('transfer', { from: f.from.value, to: f.to.value, amount: +f.amount.value, month });
  return r === 'ok' ? '' : r === 'too_much' ? `${f.from.value} has only ${E.rupees(E.budgetView(state, E.findBudget(state, f.from.value), month).left)} left.` : 'Choose two different budgets and an amount above zero.';
}); };

setInterval(() => { if (state && Date.now() > expires) closed(); }, 5000);
if (!token) closed(); else api().then(r => { state = r; expires = Date.parse(r.expires); drawDash(); }).catch(e => { if (state || !$('dash').querySelector('.hero')) $('dash').innerHTML = `<div class="in"><p>${esc(e.message)}</p></div>`; });
