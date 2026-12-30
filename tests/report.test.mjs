import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/core/engine.js';
import { reportData, cleanReport } from '../src/core/report.js';
import { makePdf } from '../src/report/pdf.js';
import { fonts } from '../src/report/fonts.js';
const now = new Date(2026, 11, 30, 12);
function books() {
  const s = E.newState('r', now); s.user.welcomed = true; for (const [name, amount] of [['Food', 5000], ['Rent', 15000], ['Bills', 5000]]) E.saveBudget(s, { name, amount }, now);
  const add = (item, amount, cat, day, pay) => s.entries.push({ id: 'e' + (++s.seq + 1000), day, at: now.toISOString(), item, amount, cat, pay, source: 'text' });
  add('rent', 10000, 'Rent', '2026-12-01', 'upi'); add('electricity bill', 8000, 'Bills', '2026-12-05', 'credit'); add('chai', 20, 'Food', '2026-12-30', 'cash'); add('taxi', 300, 'Travel', '2026-12-30'); add('dinner', 900, 'Food', '2026-11-14', 'upi'); return s;
}
const ask = (m, s = books()) => { const n = s.entries.length, r = E.handleText(s, m, now); assert.equal(s.entries.length, n, m); return r.replies.at(-1); };

test('asking for a report in different words', () => {
  const dec = { from: '2026-12-01', to: '2026-12-31', pay: null, name: null };
  for (const m of ['send my december report', 'pdf', 'send me pdf', 'can you send me the pdf of this month', 'is mahine ki pdf bhejo', 'download my expenses', 'let me know december report', 'share my report', 'I want monthly report', 'statement', 'दिसंबर की रिपोर्ट भेजो', 'share pdf with brother']) assert.deepEqual(ask(m).file?.q, dec, m);
  for (const [m, want] of [['november pdf', { from: '2026-11-01', to: '2026-11-30' }], ['last month report pdf', { from: '2026-11-01', to: '2026-11-30' }], ['upi expenses pdf', { pay: 'upi' }], ['rent pdf', { name: 'Rent' }], ['cash pdf for food', { pay: 'cash', name: 'Food' }], ['last 3 months pdf', { from: '2026-10-01', to: '2026-12-31' }], ['2026 statement', { from: '2026-01-01', to: '2026-12-31' }], ['pdf of all time', { from: '0000-01-01' }], ['today pdf', { from: '2026-12-30', to: '2026-12-30' }]]) { const q = ask(m).file?.q; assert.ok(q, m); for (const k in want) assert.equal(q[k], want[k], m); }
  const r = ask('december report pdf'); assert.equal(r.text, '*December 2026*\nTotal spent: *₹18,320* (4 expenses)\nBills is ₹3,000 over budget.'); assert.equal(r.file.name, 'Hisaab-December-2026.pdf'); assert.match(ask('send excel').text, /PDF files only/); assert.match(ask('october pdf').text, /no expenses for October 2026/); assert.ok(!ask('october pdf').file);
  const s = books(); for (const m of ['pdf printout 50 upi', 'report card fees 500 upi']) { const n = s.entries.length; E.handleText(s, m, now); assert.equal(s.entries.length, n + 1, m); s.pending = null; }
});
test('a monthly summary offers the PDF of that month', () => { const s = books(), r = ask('summary last month', s); assert.deepEqual(r.buttons.map(b => b.title), ['Get PDF']); const x = E.handleAction(s, r.buttons[0].id, new Date(2027, 1, 3)).replies[0]; assert.equal(x.file.name, 'Hisaab-November-2026.pdf'); assert.equal(ask('summary this week').buttons, undefined); });
test('the numbers in the report, and requests from a browser', () => {
  const d = reportData(books(), { from: '2026-12-01', to: '2026-12-31' }, now); assert.equal(d.total, 18320); assert.equal(d.left, 5000 + 4980 - 3000); assert.deepEqual(d.spending, [['Travel', 300]]); assert.deepEqual(d.rows.map(x => x.item), ['Rent', 'Electricity bill', 'Chai', 'Taxi']);
  assert.equal(cleanReport({ from: '2026-12-31', to: '2026-12-01' }), null); assert.equal(cleanReport({ from: '2026-12-01', to: '2026-12-31', pay: 'constructor' }).pay, null);
});
test('PDF files are made for small, large, Hindi and odd content', async () => {
  const s = books(); for (let i = 0; i < 1100; i++) s.entries.push({ id: 'e' + (5000 + i), day: '2026-12-' + String(1 + i % 28).padStart(2, '0'), item: ['बिजली का बिल', 'दूध और किराना', '🍕 pizza', 'தேநீர்', 'a very long item name that cannot fit in its column at all, ever'][i % 5], amount: 10 + i, cat: 'Food', pay: 'upi' });
  const f = await fonts(); for (const st of [E.newState('n', now), books(), s]) { const b = await makePdf(reportData(st, { from: '2026-12-01', to: '2026-12-31' }, now), f); assert.equal(Buffer.from(b.subarray(0, 5)).toString(), '%PDF-'); assert.ok(b.length < 600000, String(b.length)); }
});
