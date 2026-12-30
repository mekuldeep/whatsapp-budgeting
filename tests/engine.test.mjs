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
  ['paid Rs. 799 for wifi', 799, 'Bills'], ['maine 2 hazar rupaye kapde pe kharch kiye', 2000, 'Shopping'], ['rent 1,00,000', 100000, 'Bills'], ['2 coffee 240', 240, 'Coffee'],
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
  const s = withB(), r = T(s, t); assert.match(r.replies[0].text, /₹2,000/); assert.equal(r.replies[0].buttons[0].id.split('~')[0], 'tok'); assert.equal(s.transfers.length, 0);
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
test('list: create a new budget and assign the entry to it', () => {
  const s = withB(); T(s, 'blue tokai 180'); let r = E.handleAction(s, 'recat', now); limits(r); assert.equal(r.replies[0].list[0].id, 'rcn~' + s.entries[0].id);
  r = E.handleAction(s, 'rcn', now); limits(r); assert.match(txt(r), /call the new budget/); assert.match(txt(T(s, 'Pet Care')), /monthly amount should I set for Pet Care/); r = T(s, '2000'); limits(r);
  assert.match(txt(r), /Pet Care\*, ₹2,000[\s\S]*₹1,820 left/); assert.equal(s.entries[0].cat, 'Pet Care'); T(s, 'undo'); assert.equal(s.entries[0].cat, 'Other'); assert.ok(!E.findBudget(s, 'Pet Care'));
  E.handleAction(s, 'rcn', now); T(s, 'Gym 900'); assert.equal(E.findBudget(s, 'Gym').amount, 900); assert.equal(s.entries[0].cat, 'Gym');
  const n = s.budgets.length; E.handleAction(s, 'rcn', now); T(s, 'food'); assert.equal(s.budgets.length, n); assert.equal(s.entries[0].cat, 'Food');
  E.handleAction(s, 'rcn', now); E.handleAction(s, 'cancel', now); assert.equal(s.pending, null); E.handleAction(s, 'rcn', now); assert.match(txt(T(s, 'summary today')), /Today/); assert.equal(s.pending, null);
});
test('list: new budget in Hindi and with many budgets', () => {
  const s = withB(); for (let i = 0; i < 12; i++) E.saveBudget(s, { name: 'Budget ' + i, amount: 100 }, now); T(s, 'चाय पर 20 रुपये'); limits(E.handleAction(s, 'recat', now)); E.handleAction(s, 'rcn', now); T(s, 'चाय 500'); assert.equal(E.findBudget(s, 'चाय').amount, 500); assert.equal(s.entries[0].cat, 'चाय');
});
test('transfer list: move into a new budget', () => {
  const s = withB(); let r = T(s, 'transfer 500 from food'); limits(r); assert.equal(r.replies[0].list[0].id.split('~')[0], 'ttn'); E.handleAction(s, 'ttn', now); r = T(s, 'New Laptop'); assert.match(txt(r), /Food to New Laptop/); E.handleAction(s, 'tok', now); assert.equal(s.transfers.length, 1); assert.equal(E.findBudget(s, 'New Laptop').kind, 'goal');
});
test('old buttons never touch the wrong thing', () => {
  const s = withB(), a = T(s, 'lunch 100 cash').replies[0].buttons, b = T(s, 'coffee 50 cash').replies[0].buttons;
  assert.match(txt(E.handleAction(s, a[0].id, now)), /already undone/); assert.equal(s.entries.length, 2);
  const list = E.handleAction(s, a[1].id, now).replies[0]; assert.match(list.text, /lunch · \*₹100/); E.handleAction(s, list.list.find(x => x.title === 'Coffee').id, now); assert.deepEqual(s.entries.map(e => e.cat), ['Coffee', 'Coffee']);
  T(s, 'undo'); E.handleAction(s, b[0].id, now); assert.equal(s.entries.length, 1); assert.match(txt(E.handleAction(s, b[0].id, now)), /already undone/); assert.equal(s.entries.length, 1);
  const one = T(s, 'move 100 from Food to Trip').replies[0].buttons[0].id, two = T(s, 'move 900 from Food to Trip').replies[0].buttons; assert.match(txt(E.handleAction(s, one, now)), /no longer active/); assert.equal(s.transfers.length, 0); E.handleAction(s, two[0].id, now); assert.equal(s.transfers[0].amount, 900);
  assert.match(txt(E.handleAction(s, two[0].id, now)), /no longer active/); assert.equal(s.transfers.length, 1);
});
test('no budget yet: asks to create it, by button or by typing', () => {
  let s = fresh(), r = T(s, '150 food'); limits(r); assert.match(txt(r), /₹150[\s\S]*don't have a Food budget. Create one\?/); assert.deepEqual(r.replies[0].buttons.map(b => b.title), ['Yes, create it', 'No, choose another', 'Undo']); assert.equal(s.entries.length, 1);
  r = E.handleAction(s, r.replies[0].buttons[0].id, now); assert.match(txt(r), /monthly amount should I set for Food/); assert.match(txt(T(s, '5000')), /Food\*, ₹5,000[\s\S]*₹4,850 left/); assert.match(txt(T(s, '50 food')), /₹4,800 left/);
  for (const [say, more] of [['create a new one', '5000'], ['yes', '5000'], ['haan 5000', null], ['naya banao', '5000'], ['create a budget', '5000'], ['yes create it', '5000']]) { s = fresh(); T(s, '150 food'); r = T(s, say); if (more) T(s, more); assert.equal(E.findBudget(s, 'Food')?.amount, 5000, say); assert.equal(s.entries.length, 1, say); }
});
test('no budget yet: saying no shows the list, and moving on is fine', () => {
  const s = fresh(); T(s, 'Create a Party budget of 2000'); T(s, '150 food'); let r = T(s, 'no'); limits(r); assert.match(r.replies[0].text, /₹150/); const row = r.replies[0].list.find(x => x.title === 'Party'); assert.equal(row.desc, '₹2,000 left'); assert.equal(r.replies[0].list.find(x => x.title === 'Fuel').desc, 'Tap to create this budget');
  r = E.handleAction(s, row.id, now); assert.match(txt(r), /Party[\s\S]*₹1,850 left/); T(s, 'auto 40'); T(s, 'metro 60'); assert.equal(s.entries.length, 3); r = T(s, 'summary today'); assert.match(txt(r), /₹250/);
  r = T(s, 'xyz 90'); assert.match(txt(r), /Which budget should this go in/); limits(r); r = E.handleAction(s, r.replies[0].buttons[1].id, now); T(s, 'Gifts 1000'); assert.equal(E.findBudget(s, 'Gifts').amount, 1000);
});
test('no budget yet: an old Yes button after the budget exists', () => { const s = fresh(), b = T(s, '150 food').replies[0].buttons[0].id; T(s, 'Create a Food budget of 5000'); assert.match(txt(E.handleAction(s, b, now)), /₹4,850 left/); assert.equal(s.budgets.length, 1); });
test('no budget yet: Hinglish and Hindi', () => { const s = fresh(); assert.match(txt(T(s, 'chai pe 50 rupaye kharch hue')), /Food ka budget nahi hai. Bana dein/); T(s, 'haan'); T(s, '3000'); assert.equal(s.budgets[0].amount, 3000); limits(T(s, 'ऑटो के लिए 80 रुपये दिए')); T(s, 'हाँ'); T(s, '1000'); assert.equal(E.findBudget(s, 'Travel').amount, 1000); });
test('rename a budget by typing', () => {
  const s = fresh(); T(s, "Create a Membership's budget of 5000"); assert.equal(s.budgets[0].name, "Membership's"); T(s, 'claude 2200'); T(s, "change to Membership's"); assert.equal(s.entries[0].cat, "Membership's");
  const r = T(s, "rename the Membership's to Membership"); limits(r); assert.match(txt(r), /Renamed Membership's to \*Membership\*[\s\S]*₹2,800 left/); assert.equal(s.entries[0].cat, 'Membership'); T(s, 'claude 100'); assert.equal(s.entries[1].cat, 'Membership'); T(s, 'undo');
  E.handleAction(s, r.replies[0].buttons[0].id, now); assert.equal(s.budgets[0].name, "Membership's"); assert.equal(s.entries[0].cat, "Membership's");
  for (const [say, want] of [['rename memberships to Subs', 'Subs'], ['change the name of Subs to Online Plans', 'Online Plans'], ['please rename my online plans budget to plans', 'Plans'], ['Plans ka naam Sadasyata kar do', 'Sadasyata'], ['Sadasyata का नाम सदस्यता रखो', 'सदस्यता'], ['change सदस्यता budget name to Members', 'Members'], ['rename Members to members', 'Members']]) { T(s, say); assert.equal(s.budgets[0].name, want, say); assert.equal(s.budgets.length, 1); }
});
test('rename a budget step by step', () => {
  const s = withB(); let r = T(s, 'rename budget'); limits(r); r = E.handleAction(s, r.replies[0].list.find(x => x.title === 'Coffee').id, now); assert.match(txt(r), /new name for Coffee/); r = T(s, 'Food'); assert.match(txt(r), /already have a budget called Food/); T(s, 'Cafe visits'); assert.ok(E.findBudget(s, 'Cafe visits'));
  T(s, 'rename Food'); T(s, 'Khana'); assert.ok(E.findBudget(s, 'Khana')); r = T(s, 'rename Xyz to Abc'); assert.match(txt(r), /can't find a budget called Xyz/); limits(r); E.handleAction(s, r.replies[0].list.find(x => x.title === 'Trip').id, now); assert.ok(E.findBudget(s, 'Abc'));
  T(s, 'rename Khana'); T(s, 'cancel'); assert.equal(s.pending, null); T(s, 'rename Khana'); T(s, 'summary today'); assert.ok(E.findBudget(s, 'Khana')); T(s, 'Create a Food budget of 100'); assert.equal(E.findBudget(s, 'Food').amount, 100);
  E.handleIntent(s, { intent: 'rename', from: 'Khana', to: 'Meals' }, now); assert.ok(E.findBudget(s, 'Meals')); assert.match(txt(T(fresh(), 'rename Food to X')), /no budgets yet/);
});
test('can I afford it', () => {
  const s = withB(); let r = T(s, 'can i afford a 4K sony headphone ?'); limits(r); assert.equal(s.entries.length, 0);
  assert.match(txt(r), /sony headphone · \*₹4,000\*\nWhich budget/); r = E.handleAction(s, r.replies[0].list.find(x => x.title === 'Food').id, now); limits(r);
  assert.match(txt(r), /Yes, it fits in \*Food\*\. You would have ₹1,000 left/); assert.equal(s.entries.length, 0);
  T(s, 'okay thanks'); r = E.handleAction(s, r.replies[0].buttons[0].id, now); assert.equal(s.entries[0].amount, 4000); assert.equal(s.entries[0].cat, 'Food'); assert.match(txt(E.handleAction(s, r.replies[0].list.find(b => /undo/.test(b.id)).id, now)), /undid/);
  T(s, 'create a Shopping budget of 3000'); r = T(s, 'can i afford a 4K sony headphone ?'); limits(r); assert.match(txt(r), /Not from \*Shopping\* right now\. It has ₹3,000 left, so you are ₹1,000 short/);
  r = E.handleAction(s, r.replies[0].buttons.find(b => /Move/.test(b.title)).id, now); r = E.handleAction(s, r.replies[0].list.find(x => x.title === 'Food').id, now); assert.match(txt(r), /Move \*₹1,000\* from Food to Shopping/); T(s, 'yes');
  r = T(s, 'can i afford a 4K sony headphone ?'); assert.match(txt(r), /Yes, it fits in \*Shopping\*\. You would have ₹0 left/); T(s, 'bought it'); assert.equal(s.entries.at(-1).cat, 'Shopping');
  r = T(s, 'should i buy a 4k tv'); assert.match(txt(r), /price of 4k tv|price of tv/i); r = T(s, '30000'); assert.match(txt(r), /Not from \*Shopping\*[\s\S]*nothing left/);
  r = T(s, 'food'); assert.match(txt(r), /Not from \*Food\*/);
  assert.match(txt(T(s, 'kya main 500 ka pizza le sakta hu')), /Haan, \*Food\*/); assert.match(txt(T(s, 'क्या मैं 500 का पिज़्ज़ा ले सकता हूँ')), /₹500/); assert.match(txt(T(s, 'can i spend 200 on food')), /^\*₹200\*\nYes, it fits in \*Food\*/);
  assert.match(txt(T(s, 'can i buy 2 shirts for 1200 from my food budget')), /^shirts · \*₹1,200\*/);
  assert.match(txt(T(s, 'how much can i spend on food')), /left this month/); assert.match(txt(T(fresh(), 'can i afford shoes for 2000')), /no budgets yet/);
  E.handleIntent(s, { intent: 'afford', name: 'shoes', amount: 900, cat: 'food', lang: 'en' }, now); assert.equal(s.pending.cat, 'Food');
});
test('small talk', () => {
  for (const [say, want] of [['okay thanks', /welcome!/], ['Thank you so much bhai', /welcome!|Khushi/], ['shukriya', /Khushi|welcome!/], ['धन्यवाद', /खुशी/], ['👍', /Okay/], ['ok', /Okay/], ['great', /Glad/], ['good night', /Bye/], ['good morning', /Hello/], ['how are you?', /Hello/], ['sorry', /No problem/], ['who are you?', /Tell me what you spend/], ['no thanks', /leave it/]]) { const s = fresh(); s.user.welcomed = true; const r = T(s, say); assert.ok(!r.needAI, say); assert.match(txt(r), want, say); limits(r); assert.equal(s.entries.length, 0); }
  const s = withB(); T(s, 'uber 200'); T(s, 'ok thanks'); assert.ok(!E.findBudget(s, 'Travel')); assert.equal(s.pending?.type, 'offer'); T(s, 'no thanks'); assert.equal(s.pending, null); assert.equal(s.entries.length, 1);
  T(s, 'delete food budget'); T(s, 'yes'); assert.ok(!E.findBudget(s, 'Food')); T(s, 'good coffee 120'); assert.equal(s.entries.at(-1).amount, 120);
  assert.match(txt(E.handleIntent(s, { intent: 'offtopic', lang: 'en' }, now)), /only help with your expenses/);
});
test('amounts that cannot be saved get a clear reason', () => {
  const big = '3213465465654654'.repeat(6);
  for (const m of ['coffee ' + big, big, 'coffee 9876543210', 'food 200 coffee ' + big, 'create a Trip2 budget of ' + big, 'move ' + big + ' from Food to Trip', 'can i afford shoes for ' + big, 'it was ' + big, 'coffee 50 crore']) {
    const s = withB(), n = s.budgets.length, r = T(s, m); limits(r); assert.ok(!r.needAI, m); assert.match(txt(r), /too large, so I saved nothing/, m); assert.equal(s.entries.length, 0); assert.equal(s.budgets.length, n);
  }
  const s = withB(); T(s, 'create a Gym budget'); T(s, big); T(s, '2000'); assert.equal(E.findBudget(s, 'Gym').amount, 2000);
  assert.match(txt(T(s, 'coffee 0')), /more than ₹0/); T(s, 'flat 5 crore'); T(s, 'yes'); assert.equal(s.entries.at(-1).amount, 5e7); T(s, 'flat 2cr'); T(s, 'yes'); assert.equal(s.entries.at(-1).amount, 2e7); T(s, 'car 6 lakhs'); T(s, 'yes'); assert.equal(s.entries.at(-1).amount, 6e5);
});
test('delete one, some or all budgets, only after a yes', () => {
  for (const m of ['remove all budgets', 'delete all budgets', 'please delete all my budgets', 'delete everything', 'saare budget hatao', 'सभी बजट हटाओ']) {
    const s = withB(); T(s, 'move 500 from Food to Trip'); T(s, 'yes'); T(s, 'lunch 100'); const before = JSON.stringify([s.budgets, s.transfers]), n = s.budgets.length;
    const r = T(s, m); limits(r); assert.match(r.replies[0].buttons[0].title, /all|sab|सब/, m); assert.equal(s.budgets.length, n);
    const d = E.handleAction(s, r.replies[0].buttons[0].id, now); limits(d); assert.equal(s.budgets.length, 0); assert.equal(s.transfers.length, 0); assert.equal(s.entries.length, 1);
    E.handleAction(s, d.replies[0].buttons[0].id, now); assert.equal(JSON.stringify([s.budgets, s.transfers]), before);
  }
  const s = withB(); T(s, 'create a Tech budget of 100'); T(s, 'create a Tech Purchasing budget of 200'); let n = s.budgets.length;
  T(s, 'delete tech purchasing budget'); T(s, 'no'); assert.equal(s.budgets.length, n); T(s, 'delete tech purchasing budget'); T(s, 'yes'); assert.ok(E.findBudget(s, 'Tech')); assert.ok(!E.findBudget(s, 'Tech Purchasing'));
  T(s, 'delete tech and coffee budgets'); T(s, 'yes'); assert.equal(s.budgets.length, n - 3);
  let r = T(s, 'delete budget'); limits(r); r = E.handleAction(s, r.replies[0].list[0].id, now); T(s, 'yes'); assert.equal(s.budgets.length, n - 4);
  r = T(s, 'delete xyz budget'); assert.match(txt(r), /can't find a budget called xyz/);
  E.handleIntent(s, { intent: 'delete_budget', name: 'all', lang: 'en' }, now); assert.ok(s.budgets.length); assert.equal(s.pending.type, 'delete');
});
test('reset one or all budgets, only after a yes', () => {
  const s = withB(); T(s, 'lunch 300'); T(s, 'coffee 100');
  const f = E.budgetView(s, E.findBudget(s, 'Food'), E.monthKey(now)); assert.equal(f.spent, 300);
  let r = T(s, 'reset food budget'); limits(r); assert.match(txt(r), /deletes 1 expense \(₹300\)/); assert.equal(s.entries.length, 2); r = T(s, 'yes'); assert.match(txt(r), /₹5,000 left/); assert.equal(s.entries.length, 1); assert.ok(E.findBudget(s, 'Food'));
  T(s, 'undo'); assert.equal(s.entries.length, 2); r = T(s, 'reset all budgets'); limits(r); assert.equal(s.entries.length, 2); E.handleAction(s, r.replies[0].buttons[0].id, now); assert.equal(s.entries.length, 0); assert.ok(s.budgets.length);
  assert.match(txt(T(s, 'food budget reset karo')), /Reset karne ko kuch nahi|Nothing to reset/); r = T(s, 'reset'); assert.ok(r.replies[0].list.some(x => x.id.startsWith('wp:all')));
});
test('everyday phrasings are read correctly', () => {
  const items = m => { const s = withB(); T(s, m); return s.entries.map(e => [e.item, e.amount]); };
  assert.deepEqual(items('chai 20 samosa 30'), [['chai', 20], ['samosa', 30]]); assert.deepEqual(items('20 chai 30 samosa'), [['chai', 20], ['samosa', 30]]); assert.deepEqual(items('2 coffee 240').map(x => x[1]), [240]); assert.deepEqual(items('coffee 2 cups 240').map(x => x[1]), [240]);
  assert.deepEqual(items('coffee120'), [['coffee', 120]]); assert.deepEqual(items('120coffee'), [['coffee', 120]]); assert.deepEqual(items('sugar 500gms 60').map(x => x[1]), [60]); assert.deepEqual(items('can you save 300 for medicine'), [['medicine', 300]]);
  for (const [m, want] of [['add 1000 to food budget', 6000], ['increase food budget by 1000', 6000], ['increase food budget to 8000', 8000], ['reduce food budget by 500', 4500], ['decrease food budget to 3000', 3000], ['food budget 8000', 8000], ['food ka budget 7000', 7000], ['set food 7000', 7000], ['food ka budget 1000 badhao', 6000]]) { const s = withB(); T(s, m); assert.equal(E.findBudget(s, 'Food').amount, want, m); assert.equal(s.entries.length, 0, m); }
  const s = withB(); T(s, 'lunch 100'); T(s, 'coffee 50'); T(s, 'uber 70'); T(s, 'no'); assert.match(txt(T(s, 'what is my food budget')), /₹4,900 left/); let r = T(s, 'show last 2 expenses'); assert.match(txt(r), /uber[\s\S]*coffee/i); assert.ok(!/lunch/.test(txt(r))); assert.equal(s.entries.length, 3);
  assert.match(txt(T(s, 'where did i spend the most')), /Total/); T(s, 'edit last expense to 200'); assert.equal(s.entries.at(-1).amount, 200); T(s, 'change last expense to coffee'); assert.equal(s.entries.at(-1).cat, 'Coffee');
  r = T(s, 'delete lunch'); limits(r); assert.equal(s.entries.length, 3); T(s, 'yes'); assert.equal(s.entries.length, 2); T(s, 'undo'); assert.equal(s.entries[0].item, 'lunch');
  r = T(s, 'delete all expenses'); limits(r); T(s, 'no'); assert.equal(s.entries.length, 3); T(s, 'delete all expenses'); T(s, 'yes'); assert.equal(s.entries.length, 0); assert.ok(s.budgets.length); T(s, 'undo'); assert.equal(s.entries.length, 3);
  r = T(s, 'dinner'); assert.match(txt(r), /How much/); T(s, '250'); assert.deepEqual([s.entries.at(-1).item, s.entries.at(-1).amount, s.entries.at(-1).source], ['dinner', 250, 'text']); assert.match(txt(T(s, 'hii')), /Tell me what you spend/);
});
test('an expense above one lakh is confirmed first', () => {
  const s = withB(); let r = T(s, 'coffee 1000000'); limits(r); assert.match(txt(r), /Is that right/); assert.equal(s.entries.length, 0); T(s, 'no'); assert.equal(s.entries.length, 0);
  T(s, 'coffee 1000000'); T(s, '120'); assert.equal(s.entries[0].amount, 120); r = T(s, 'coffee 1000000'); E.handleAction(s, r.replies[0].buttons[0].id, now); assert.equal(s.entries[1].amount, 1000000); T(s, 'coffee 100000'); assert.equal(s.entries.length, 3);
});
test('picking a suggested budget asks only for the amount', () => {
  const s = withB(); T(s, 'shoes 4000'); let r = T(s, 'no'); limits(r); const row = r.replies[0].list.find(x => x.title === 'Travel'); assert.match(row.desc, /create this budget/);
  r = E.handleAction(s, row.id, now); limits(r); assert.equal(s.entries[0].cat, 'Travel'); assert.match(txt(r), /How much do you want to budget for Travel/); r = T(s, '6000'); assert.match(txt(r), /Budget created: \*Travel\*, ₹6,000[\s\S]*₹2,000 left/); assert.equal(s.entries.length, 1);
  T(s, 'medicine 90'); r = T(s, 'no'); r = E.handleAction(s, r.replies[0].list.find(x => x.title === 'Bills').id, now); r = E.handleAction(s, r.replies[0].buttons[0].id, now); assert.match(txt(r), /saved in Bills/); assert.ok(!E.findBudget(s, 'Bills')); assert.equal(s.entries.at(-1).cat, 'Bills');
});
test('a number answers "Create one?", and a misspelt question is not an expense', () => {
  const s = withB(); T(s, 'shoes 4000'); const r = T(s, '5000'); assert.match(txt(r), /Budget created: \*Shopping\*, ₹5,000/); assert.equal(s.entries.length, 1); T(s, 'undo'); assert.ok(!E.findBudget(s, 'Shopping')); T(s, 'uber 100'); T(s, 'chai 20'); assert.equal(s.entries.length, 3);
  for (const m of ['can i appord shoes for 4000', 'can i aford shoes for 4000 ?', 'can we affrod shoes for 4000', 'can i take shoes for 4000']) { const n = withB(), x = T(n, m); assert.equal(n.entries.length, 0, m); assert.match(txt(x), /shoes · \*₹4,000\*/, m); }
  const n = withB(); T(n, 'can i add 300 for lunch'); assert.equal(n.entries.length, 1);
});
test('payment method: read when typed', () => {
  const got = m => { const s = withB(); T(s, m); return s.entries.map(e => [e.item, e.amount, e.pay || null]); };
  for (const [m, want] of [['chai 20 paid through UPI', [['chai', 20, 'upi']]], ['paid cash 500 for lunch', [['lunch', 500, 'cash']]], ['credit card se 700 ka petrol', [['petrol', 700, 'credit']]], ['rent 15000 bank transfer', [['rent', 15000, 'bank']]], ['lunch 200 using my debit card', [['lunch', 200, 'debit']]], ['चाय 20 नकद', [['चाय', 20, 'cash']]], ['gpay se 200 recharge', [['recharge', 200, 'upi']]],
    ['chai 20 cash, auto 80 upi', [['chai', 20, 'cash'], ['auto', 80, 'upi']]], ['credit card bill 5000', [['credit card bill', 5000, null]]], ['birthday card 50', [['birthday card', 50, null]]], ['paid through hdfc credit card 300 lunch', [['lunch', 300, 'credit']]]]) assert.deepEqual(got(m), want, m);
  const s = withB(); const r = T(s, 'lunch 100 upi'); assert.match(txt(r), /→ Food · UPI/); assert.ok(!/How did you pay/.test(txt(r))); assert.match(r.replies[0].buttons[0].title, /Undo/); limits(r);
  T(s, 'paid 500 cash'); T(s, 'groceries'); assert.equal(s.entries.at(-1).pay, 'cash'); T(s, 'no thanks'); T(s, '300'); T(s, 'medicine by upi'); assert.deepEqual([s.entries.at(-1).item, s.entries.at(-1).pay], ['medicine', 'upi']); T(s, 'transfer 500 from Food to Coffee'); assert.equal(s.pending.type, 'transfer');
});
test('payment method: asked once when not typed', () => {
  const s = withB(); let r = T(s, 'lunch 100'); limits(r); assert.match(txt(r), /How did you pay\?/); assert.deepEqual(r.replies[0].list.map(x => x.title), ['UPI', 'Credit card', 'Debit card', 'Bank transfer', 'Cash', 'Change budget', 'Undo']);
  r = E.handleAction(s, r.replies[0].list[0].id, now); limits(r); assert.match(txt(r), /Paid by \*UPI\*/); assert.equal(s.entries[0].pay, 'upi'); E.handleAction(s, r.replies[0].buttons[0].id, now); assert.equal(s.entries.length, 0);
  T(s, 'lunch 100'); T(s, 'upi'); assert.equal(s.entries[0].pay, 'upi'); T(s, 'coffee 50'); T(s, 'chai 20'); assert.equal(s.entries.length, 3); assert.equal(s.entries[1].pay, undefined); T(s, 'change payment to cash'); assert.equal(s.entries[2].pay, 'cash');
  r = T(s, 'lunch 150 and coffee 80'); limits(r); E.handleAction(s, r.replies[0].list.find(x => x.title === 'Cash').id, now); assert.deepEqual(s.entries.slice(-2).map(e => e.pay), ['cash', 'cash']);
  r = T(s, 'uber 90'); assert.ok(!/How did you pay/.test(txt(r))); r = E.handleAction(s, r.replies[0].buttons[0].id, now); r = T(s, '2000'); limits(r); assert.match(txt(r), /Budget created[\s\S]*How did you pay/); T(s, 'cash'); assert.equal(s.entries.at(-1).pay, 'cash');
  r = T(s, 'medicine 60'); T(s, 'gpay'); assert.equal(s.entries.at(-1).pay, 'upi'); assert.equal(s.pending.type, 'offer');
});
test('payment method: summaries, bills, dashboard and AI', () => {
  const s = withB(); T(s, 'lunch 100 upi'); T(s, 'coffee 50 cash'); T(s, 'dinner 200 credit card'); T(s, 'chai 20'); assert.match(txt(T(s, 'summary today')), /Paid by: Credit card ₹200, UPI ₹100, Cash ₹50, not set ₹20/);
  assert.match(txt(T(s, 'how much did i spend by upi this month')), /Total UPI: \*₹100\*/); assert.match(txt(T(s, 'cash kharcha is mahine')), /Cash: \*₹50\*/);
  let r = E.handleIntent(s, { intent: 'bill', shop: 'Cafe', amount: 90, cat: 'Food', pay: 'upi' }, now, 'bill'); assert.equal(s.entries.at(-1).pay, 'upi'); r = E.handleIntent(s, { lang: 'en', intent: 'bill', shop: 'Cafe', amount: 95, cat: 'Food', pay: '__proto__' }, now, 'bill'); assert.equal(s.entries.at(-1).pay, undefined); assert.match(txt(r), /How did you pay/);
  E.handleIntent(s, { intent: 'expense', lang: 'en', items: [{ item: 'momos', amount: 80, cat: 'Food', pay: 'cash' }] }, now); assert.equal(s.entries.at(-1).pay, 'cash');
  const e = s.entries[0]; assert.equal(E.applyEdit(s, 'saveEntry', { ...e, pay: 'bank' }, now), 'ok'); assert.equal(s.entries[0].pay, 'bank'); E.applyEdit(s, 'saveEntry', { ...s.entries[0], pay: '' }, now); assert.equal(s.entries[0].pay, null);
});
test('lists payments by method, budget or item', () => {
  const s = withB(); for (const m of ['chai 20 upi', 'coffee 200 upi', 'lunch 180 cash', 'pizza 400 credit card', 'samosa 30', 'kal dinner 90 upi']) T(s, m); const n = s.entries.length; s.lang = 'en';
  for (const m of ['show me all UPI payments ?', 'upi payments', 'saare upi payment dikhao', 'which payments did i make by upi', 'what did i pay by gpay', 'upi se kya kya kharcha kiya', 'सभी यूपीआई भुगतान दिखाओ']) { const r = T(s, m); assert.ok(!r.needAI, m); limits(r); assert.match(txt(r), /₹310\* \(3\)[\s\S]*₹200[\s\S]*₹20/, m); assert.ok(!/₹180|₹400/.test(txt(r)), m); }
  assert.match(txt(T(s, 'card payments')), /Card payments[\s\S]*₹400/); assert.match(txt(T(s, 'show all food payments by upi')), /₹110\* \(2\)/); assert.match(txt(T(s, 'show all pizza payments')), /₹400\* \(1\)/); assert.match(txt(T(s, 'show all payments')), /₹920\* \(6\)/); assert.match(txt(T(s, 'bank transfers this week')), /Nothing found/); assert.match(txt(T(s, 'upi payments')), /1 expense has no payment method/);
  assert.match(txt(T(s, 'show my expenses')), /Paid by/); assert.match(txt(E.handleIntent(s, { intent: 'list', pay: 'cash', ranges: ['all'], lang: 'en' }, now)), /₹180\* \(1\)/); assert.equal(s.entries.length, n);
  const b = withB(); for (let i = 0; i < 40; i++) T(b, 'chai 20 upi'); const r = T(b, 'show all upi payments'); limits(r); assert.match(txt(r), /and 25 more/);
});

test('a budget name that is close but not the same is asked about, never guessed', () => {
  const now = new Date(2026, 11, 29, 12), mk = (...names) => { const s = E.newState('w', now); s.user.welcomed = true; for (const name of names) E.saveBudget(s, { name, amount: 5000 }, now); return s; };
  const say = (s, m) => E.handleText(s, m, now).replies.at(-1), tap = (s, r, t) => E.handleAction(s, (r.buttons || r.list).find(x => x.title === t).id, now).replies.at(-1), titles = r => (r.buttons || r.list || []).map(x => x.title);
  let s = mk('Coffee', 'Bill Into That', 'Bills'), r = say(s, 'how much left in bill budgte ?'); assert.match(r.text, /don't have a \*Bill\* budget.\nWhich one did you mean/); assert.deepEqual(titles(r), ['Bills', 'Bill Into That', 'Create new budget']); assert.match(tap(s, r, 'Bills').text, /\*Bills\*\n?.*₹5,000 left/);
  s = mk('Coffee', 'Bills'); r = say(s, 'change bill budget to 9000'); assert.match(r.text, /Did you mean \*Bills\*/); assert.equal(s.budgets.length, 2); assert.match(say(s, 'yes').text, /Bills changed from ₹5,000 to \*₹9,000/); assert.equal(s.budgets.length, 2);
  r = say(s, 'create a bill budget'); r = tap(s, r, 'Create new budget'); assert.match(r.text, /amount should I set for Bill/); assert.match(say(s, '700').text, /Budget created: \*Bill\*, ₹700/); assert.equal(s.budgets.length, 3); assert.match(say(s, 'bill budget').text, /₹700 left/);
  s = mk('Coffee', 'Bills'); r = say(s, 'move 500 from bill to coffee'); assert.deepEqual(titles(r), ['Bills', 'Cancel']); assert.match(tap(s, r, 'Bills').text, /Move \*₹500\* from Bills to Coffee/); r = say(s, 'delete cofee budget'); assert.match(tap(s, r, 'Coffee').text, /Delete the \*Coffee\* budget/); say(s, 'cancel'); assert.equal(s.budgets.length, 2);
  r = say(s, 'how much left in rent budget'); assert.match(r.text, /don't have a \*Rent\* budget.\nDo you want to create it/); assert.match(say(s, 'yes').text, /amount should I set for Rent/); r = say(s, 'bill budget'); say(s, 'no'); assert.equal(s.pending, null);
  for (const m of ['how much is left', 'budget left', 'show my budgets', 'kitna bacha hai', 'how much money is left this month', 'what is my buget']) { r = say(mk('Coffee', 'Bills'), m); assert.match(r.text, /Coffee: .*\nBills: /, m); }
  for (const m of ['Create a Food budget of 5000', 'create a Trip fund 9000', 'Rent ka 8000 ka budget banao']) assert.match(say(mk('Coffee', 'Bills'), m).text, /Budget created|budget|fund|goal|ban gaya/i, m);
  for (const [m, n] of [['create a bill budget and add 5000 into that', 'Bill'], ['create new budget bill and put 5000 into that', 'Bill']]) { s = mk('Coffee'); say(s, m); assert.equal(s.budgets.at(-1).name, n); assert.equal(s.budgets.at(-1).amount, 5000); }
});

test('polite openings are not read as an item, and a list is never empty when there is something to show', () => {
  const now = new Date(2026, 11, 30, 12), mk = () => { const s = E.newState('w', now); s.user.welcomed = true; for (const [name, amount] of [['Coffee', 2000], ['Rent', 15000]]) E.saveBudget(s, { name, amount }, now); for (const m of ['coffee 120 upi', 'rent 8000 upi', 'coffee 60 cash']) E.handleText(s, m, now); s.pending = null; return s; };
  for (const m of ['let me know all UPi expense of this month', 'show me all upi expense of this month', 'i want to see all upi expense of this month', 'can you tell me my upi payments', 'i need all my upi transactions', 'share all upi expense of this month', 'send me all upi expenses', 'let me check my upi expenses', 'just show upi', 'i would like to know my upi expenses', 'give me details of all upi payments']) { const s = mk(), r = E.handleText(s, m, now); assert.match(r.replies.at(-1).text, /^\*UPI payments\*.*\nTotal: \*₹8,120\* \(2\)/, m); assert.ok(!r.needAI); assert.equal(s.entries.length, 3); }
  const say = m => E.handleText(mk(), m, now).replies.at(-1).text; assert.match(say('let me know my budget'), /Coffee: .*\nRent: /); assert.match(say('let me know how much left in coffee'), /Coffee\*\n₹1,820 left/); assert.match(say('let me add coffee 50'), /₹50\* → Coffee/); assert.match(say('can i afford shoes for 1000'), /shoes|afford|left|budget/i); assert.match(say('show cofee expenses'), /Coffee payments/);
  const r = E.handleText(mk(), 'show upi expense for pizza', now); assert.ok(r.needAI && r.useful); assert.match(r.fallback.text, /I found nothing for "pizza". Here is the rest:\n\n\*UPI payments\*\nTotal: \*₹8,120/);
});
