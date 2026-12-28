import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/core/engine.js';

const now = new Date(2026, 11, 28, 17, 0); // Monday
const fresh = () => { const s = E.newState('t', now); s.user.welcomed = true; return s; };
const T = (s, t, d = now) => E.handleText(s, t, d);
const txt = r => r.replies.map(x => x.text).join('\n');
const withB = () => { const s = fresh(); T(s, 'Create a Food budget of 5000'); T(s, 'Create a Coffee budget of ₹1,000'); T(s, 'create a Trip goal of 20000'); return s; };
function limits(r) { for (const x of r.replies) { assert.ok(!x.buttons || x.buttons.length <= 3); assert.ok(!x.list || (x.list.length && x.list.length <= 10)); for (const b of x.buttons || []) assert.ok([...b.title].length <= 20, b.title); for (const b of x.list || []) assert.ok([...b.title].length <= 24); } }

const expense = [
  ['coffee 120', 120, 'Coffee'], ['200 chai', 200, 'Food'], ['450 uber', 450, 'Travel'], ['₹1,250 groceries', 1250, 'Groceries'], ['petrol 1.5k', 1500, 'Fuel'],
  ['chai pe 50 rupaye kharch hue', 50, 'Food'], ['चाय पर ५० रुपये खर्च हुए', 50, 'Food'], ['मैंने ऑटो के लिए 80 रुपये दिए', 80, 'Travel'], ['I spent 300 on lunch today', 300, 'Food'],
  ['paid Rs. 799 for wifi', 799, 'Bills'], ['maine 2 hazar rupaye kapde pe kharch kiye', 2000, 'Shopping'], ['rent 1,20,000', 120000, 'Bills'], ['2 coffee 240', 240, 'Coffee'],
];
for (const [t, a, c] of expense) test('expense: ' + t, () => { const s = withB(); const n = s.entries.length; T(s, t); assert.equal(s.entries.length, n + 1); assert.equal(s.entries.at(-1).amount, a); assert.equal(s.entries.at(-1).cat, c); });

test('several expenses and yesterday', () => {
  const s = fresh(); T(s, 'coffee 120, auto 80 and lunch 200'); assert.deepEqual(s.entries.map(e => e.amount), [120, 80, 200]);
  T(s, 'kal dinner pe 400 kharch kiye'); assert.equal(s.entries.at(-1).day, '2026-12-27');
});
const budgets = [
  ['Create a Coffee budget of ₹1,000', 'Coffee', 1000], ['hey create a new fund called coffee with budget 1500', 'Coffee', 1500], ['Coffee ka 1000 ka budget banao', 'Coffee', 1000], ['कॉफी का 1000 का बजट बनाओ', 'Coffee', 1000],
  ['make a new budget for Pet Care 2000', 'Pet Care', 2000], ['set food budget to 6000', 'Food', 6000], ['naya budget banao shopping naam ka 3000', 'Shopping', 3000],
];
for (const [t, n, a] of budgets) test('budget: ' + t, () => { const s = fresh(); T(s, t); assert.equal(s.budgets.length, 1); assert.equal(s.budgets[0].name, n); assert.equal(s.budgets[0].amount, a); });
test('budget without amount asks for it', () => {
  const s = fresh(); let r = T(s, 'hey create a new fund called coffee along with budget'); assert.match(txt(r), /monthly amount/); assert.equal(s.budgets.length, 0);
  T(s, '1000'); assert.equal(s.budgets[0].name, 'Coffee'); assert.equal(s.budgets[0].amount, 1000);
  r = T(s, 'create a budget'); assert.match(txt(r), /call this budget/); T(s, 'Gym'); T(s, '900 rupees'); assert.equal(s.budgets[1].name, 'Gym'); assert.equal(s.budgets[1].amount, 900);
});
test('left amount and overspend', () => {
  const s = withB(); assert.match(txt(T(s, 'coffee 120')), /₹880 left/); assert.match(txt(T(s, 'coffee 1000')), /₹120 over/); assert.match(txt(T(s, 'how much is left in food?')), /₹5,000 left/);
});
test('summaries in three languages', () => {
  const s = withB(); s.entries.push({ id: 'e900', day: '2026-12-22', item: 'x', amount: 700, cat: 'Food' }, { id: 'e901', day: '2026-11-10', item: 'x', amount: 90, cat: 'Food' }); T(s, 'coffee 120');
  assert.match(txt(T(s, 'summary this week')), /This week[\s\S]*₹120/); assert.match(txt(T(s, 'pichle hafte kitna kharcha hua')), /Pichle hafte[\s\S]*₹700/);
  assert.match(txt(T(s, 'इस महीने कितना खर्च हुआ?')), /इस महीने[\s\S]*₹820/); assert.match(txt(T(s, 'last month summary')), /₹90/);
  const all = txt(T(s, 'what is the summary of my this week last week and this month')); assert.match(all, /This week/); assert.match(all, /Last week/); assert.match(all, /This month/);
  assert.match(txt(T(s, 'how much did I spend on food this month')), /Total Food: \*₹700/);
});
for (const t of ['move 2000 from Food to Trip', 'Food se Trip me 2000 daalo', 'transfer 2000 from food budget to trip', 'Food से Trip में 2000 डालो']) test('transfer: ' + t, () => {
  const s = withB(), r = T(s, t); assert.match(r.replies[0].text, /₹2,000/); assert.equal(r.replies[0].buttons[0].id, 'tok'); assert.equal(s.transfers.length, 0);
  E.handleAction(s, 'tok', now); const v = Object.fromEntries(E.monthViews(s, '2026-12').map(x => [x.name, x.left])); assert.equal(v.Food, 3000); assert.equal(v.Trip, 2000);
  T(s, 'undo'); assert.equal(s.transfers.length, 0);
});
test('month end buttons, step by step', () => {
  const s = withB(); let r = T(s, 'month end summary'); limits(r); r = E.handleAction(s, r.replies[0].buttons[0].id, now); limits(r);
  r = E.handleAction(s, r.replies[0].list.find(x => x.title === 'Food').id, now); limits(r); r = E.handleAction(s, r.replies[0].list.find(x => x.title === 'Trip').id, now); limits(r);
  r = E.handleAction(s, 'ta:half', now); r = E.handleAction(s, 'tok', now); assert.equal(s.transfers[0].amount, 2500); assert.match(txt(E.handleAction(s, 'tok', now)), /no longer active/); assert.equal(s.transfers.length, 1);
});
test('cannot move more than is left; new goal is created', () => {
  const s = withB(); assert.match(txt(T(s, 'move 9000 from Food to Trip')), /only ₹5,000/); T(s, '1000'); T(s, 'yes'); assert.equal(s.transfers[0].amount, 1000);
  T(s, 'move 500 from Food to Laptop'); T(s, 'haan'); assert.equal(s.budgets.at(-1).name, 'Laptop'); assert.equal(s.budgets.at(-1).kind, 'goal');
});
test('last month leftover can move into this month', () => {
  const s = withB(), jan = new Date(2027, 0, 2); T(s, 'move 2000 from Food to Trip last month', jan); s.pending.to = 'Trip'; s.pending.month = '2026-12'; E.handleAction(s, 'tok', jan);
  const f = E.findBudget(s, 'Food'); assert.equal(E.budgetView(s, f, '2026-12').left, 3000); assert.equal(E.budgetView(s, f, '2027-01').left, 5000);
});
test('undo, correct and learning', () => {
  const s = withB(); T(s, 'blue tokai 300'); assert.equal(s.entries[0].cat, 'Other'); T(s, 'change to Coffee'); assert.equal(s.entries[0].cat, 'Coffee'); T(s, 'it was 250'); assert.equal(s.entries[0].amount, 250);
  T(s, 'blue tokai 100'); assert.equal(s.entries[1].cat, 'Coffee'); T(s, 'undo'); assert.equal(s.entries.length, 1); T(s, 'galat hai'); assert.equal(s.entries[0].amount, 300);
});
test('dashboard link expires', () => { const s = fresh(), r = T(s, 'dashboard'), k = r.replies[0].link.token; assert.ok(E.linkValid(s, k, now)); assert.ok(!E.linkValid(s, k, new Date(now.getTime() + 15 * 60e3 + 1))); assert.ok(!E.linkValid(s, 'x', now)); });
test('first message creates the account and is still saved', () => { const s = E.newState('n', now), r = T(s, 'chai 20'); assert.match(r.replies[0].text, /Welcome/); assert.equal(s.entries.length, 1); assert.ok(!/Welcome/.test(txt(T(s, 'chai 20')))); });
test('income and money sent to people are handled', () => { const s = withB(); T(s, 'salary 50000 received'); assert.equal(s.entries.length, 0); T(s, 'transfer 5000 to mom'); assert.equal(s.entries.length, 1); });
test('unclear text goes to AI; AI output is checked', () => {
  const s = withB(); assert.ok(T(s, 'bhai woh wala dikha na').needAI);
  E.handleIntent(s, { intent: 'expense', items: [{ item: 'Pani puri', amount: 60, cat: 'Food', day: '2026-12-28' }, { item: 'x', amount: -5 }] }, now); assert.equal(s.entries.length, 1);
  E.handleIntent(s, { intent: 'expense', items: [{ item: 'a', amount: '900' }] }, now); assert.equal(s.entries.length, 1); assert.equal(E.cleanIntent({ intent: 'drop' }).intent, 'unknown');
});
test('bills: clear, unclear and unreadable', () => {
  const s = withB(); E.handleIntent(s, { intent: 'bill', shop: 'Cafe Aroma', amount: 450, day: '2026-12-27', cat: 'Coffee' }, now); assert.equal(s.entries[0].day, '2026-12-27');
  let r = E.handleIntent(s, { intent: 'bill', shop: 'Store', amount: 780, unclear: true, cat: 'Food' }, now); assert.equal(s.entries.length, 1); assert.match(txt(r), /not sure/); T(s, '730'); assert.equal(s.entries[1].amount, 730);
  r = E.handleIntent(s, { intent: 'bill', amount: null }, now); assert.match(txt(r), /couldn't read/);
});
test('rename keeps entries; delete can be undone', () => {
  const s = withB(); T(s, 'coffee 100'); const c = E.findBudget(s, 'Coffee'); E.saveBudget(s, { id: c.id, name: 'Cafe', amount: 1000 }, now); assert.equal(s.entries[0].cat, 'Cafe');
  assert.equal(E.saveBudget(s, { name: 'food', amount: 1 }, now), 'exists'); T(s, 'delete cafe budget'); E.handleAction(s, 'delok', now); assert.ok(!E.findBudget(s, 'Cafe')); T(s, 'undo'); assert.ok(E.findBudget(s, 'Cafe'));
});
test('sample account is sensible', () => { const s = E.sampleState(now); for (const v of E.monthViews(s, '2026-12')) assert.ok(v.total >= 0 && v.spent > 0 || v.goal, v.name); limits(T(s, 'transfer budget')); console.log(E.monthViews(s, '2026-12').map(v => [v.name, v.total, v.spent, v.left])); });
test('changing a budget keeps past months', () => { const s = E.sampleState(now), f = E.findBudget(s, 'Food'); E.saveBudget(s, { id: f.id, name: 'Food', amount: 9000 }, now); const g = E.findBudget(s, 'Food'); assert.equal(E.budgetView(s, g, '2026-12').total, 9000); assert.equal(E.budgetView(s, g, '2026-11').total, 5500); });
