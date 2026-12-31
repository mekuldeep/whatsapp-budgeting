import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/core/engine.js';
import { toWhatsApp } from '../src/whatsapp/format.js';
import { reportData, cleanReport } from '../src/core/report.js';
const now = new Date(2026, 11, 31, 12);
const chat = () => { const s = Object.assign(E.newState('a', now), { user: { id: 'a', name: 'Kuldeep', email: 'k@example.com', welcomed: true } }), ok = r => { r.replies.forEach(x => toWhatsApp(x, { to: 'x', siteUrl: 'https://x', dashboardUrl: 'https://x' })); return r.replies; };
  return { s, say: m => ok(E.handleText(s, m, now)), press: (r, t) => { const b = [...(r.buttons || []), ...(r.list || [])].find(x => x.title === t); assert.ok(b, `no ${t} in ${JSON.stringify(r)}`); return ok(E.handleAction(s, b.id, now)); } }; };

test("spending on a new person adds them, and shows what it was for", () => {
  const { s, say, press } = chat(); let [r] = say("i paid 10k vihaan's school fees"); assert.match(r.text, /school fees · \*₹10,000\*[\s\S]*\*Vihaan\* is added to your family. Spent on \*Vihaan\* so far: \*₹10,000\*/); assert.deepEqual(s.members.map(m => m.name), ['Vihaan']); assert.equal(s.entries[0].item, 'school fees'); assert.equal(s.entries[0].member, s.members[0].id);
  assert.match(r.text, /How did you pay\?$/); assert.deepEqual(r.list.map(x => x.title), ['UPI', 'Credit card', 'Debit card', 'Bank transfer', 'Cash', 'Change budget', 'Not a member', 'Undo']); [r] = press(r, 'UPI'); assert.equal(s.entries[0].pay, 'upi'); assert.deepEqual(r.buttons.map(x => x.title), ['Undo', 'See spending', 'Split']);
  [r] = press(r, 'See spending'); assert.match(r.text, /^\*Vihaan\*\nTotal spent: \*₹10,000\*\nThis month: ₹10,000\n\n31 Dec: school fees · \*₹10,000\*$/);
  for (const [m, item, amount] of [['2000 vihaan shoes upi', 'shoes', 2000], ['spent 500 on vihaan', 'other', 500], ['vihaans books 300 cash', 'books', 300], ['gave 100 to vihaan', 'other', 100], ['add 700 to vihaan', 'other', 700], ['विहान', null]]) { if (!item) continue; say(m); s.pending = null; const e = s.entries.at(-1); assert.deepEqual([e.item, e.amount, e.member], [item, amount, s.members[0].id], m); }
  assert.equal(s.members.length, 1); for (const m of ['vihaan', 'show vihaan expenses', 'how much did i spend on vihaan', 'vihaan ka kharcha', 'vihaan total']) assert.match(say(m)[0].text, /₹13,600/, m); assert.match(say('vihaan school fees')[0].text, /: \*₹10,000\*\n\n31 Dec: school fees/); assert.match(say('how much on vihaan last month')[0].text, /last month\)\nNothing spent/);
  assert.match(say('show all my expenses')[0].text, /school fees \(for Vihaan\) · \*₹10,000\*/); assert.match(E.books(s).entries[0].split, /for Vihaan/); assert.ok(reportData(s, { from: '2026-12-01', to: '2026-12-31' }, now).rows.some(x => x.item === 'School fees (for Vihaan)'));
});
test('other ways to say it, in other languages too', () => {
  for (const [m, name, item] of [['vihaan ki school fees 10000', 'Vihaan', 'school fees'], ['school fees for vihaan 10000', 'Vihaan', 'school fees'], ['विहान की स्कूल फीस 10000', 'विहान', 'स्कूल फीस'], ["my son vihaan's tuition 4000", 'Vihaan', 'tuition'], ["papa's medicine 500", 'Papa', 'medicine']]) { const { s, say } = chat(); say(m); assert.deepEqual([s.members[0]?.name, s.entries[0].item], [name, item], m); }
  const { s, say } = chat(); say("papa's medicine 500, vihaan's books 300"); assert.deepEqual(s.members.map(m => m.name), ['Papa', 'Vihaan']); say("father's medicine 200"); assert.equal(s.members.length, 2); say('vihaan school fees 150000'); assert.match(E.handleText(s, 'yes', now).replies[0].text, /Vihaan/); assert.equal(s.entries.at(-1).amount, 150000);
});
test('shops and ordinary words are not family members', () => {
  const { s, say } = chat(); for (const m of ["mcdonald's burger 200", "domino's 500", "levi's jeans 2000", "today's lunch 100", 'doodh ka bill 500', 'coffee for office 90', 'petrol ke liye 500', 'school fees 9000', "women's day gift 300"]) { say(m); s.pending = null; assert.equal(s.members.length, 0, m); }
  const c = chat(); let [r] = c.say("wendell's cake 400"); assert.equal(c.s.members.length, 1); [r] = c.press(r, 'Not a member'); assert.match(r.text, /not a family member[\s\S]*How did you pay/); assert.equal(c.s.members.length, 0); assert.equal(c.s.entries[0].item, "wendell's cake"); assert.equal(c.s.entries[0].member, undefined); c.say("wendell's bread 50"); assert.equal(c.s.members.length, 0);
});
test('adding, listing and removing by name, with no email', () => {
  const { s, say, press } = chat(); let [r] = say('show my family'); assert.match(r.text, /not added any family members yet[\s\S]*What is their name/); [r] = say('vihaan'); assert.match(r.text, /\*Vihaan\* is added to your family. They don't need an account/); say('add my mother sunita to family'); say('add family member'); say('cancel'); assert.deepEqual(s.members.map(m => [m.name, m.rel]), [['Vihaan', null], ['Sunita', 'Mother']]);
  say("mom's saree 3000"); s.pending = null; assert.equal(s.entries[0].member, s.members[1].id); [r] = say('family'); assert.match(r.text, /Your family \(2\)\*[\s\S]*\*Vihaan\*: ₹0 in total[\s\S]*\*Sunita\*: ₹3,000 in total/); [r] = press(r, 'Sunita'); assert.match(r.text, /saree · \*₹3,000\*/);
  [r] = say('remove sunita'); assert.match(r.text, /Do you want to remove \*Sunita\*/); press(r, 'Yes, remove'); assert.equal(s.members.length, 1); assert.equal(s.entries.length, 1); assert.doesNotMatch(say('show all my expenses')[0].text, /Sunita/);
});
test('undo takes back the expense and the member it made', () => { const { s, say } = chat(); say("vihaan's school fees 10000"); say('undo'); assert.equal(s.entries.length, 0); assert.equal(s.members.length, 0); say('add family member vihaan'); say("vihaan's school fees 10000"); say('undo'); assert.equal(s.members.length, 1); });

test('the dashboard can move an expense to a member, and a PDF can be about one person or one way of paying', () => {
  const { s, say } = chat(); say("vihaan's school fees 10000 upi"); say('petrol 500 cash'); say('milk 60'); s.pending = null; const id = s.members[0].id, q = x => cleanReport({ from: '2026-12-01', to: '2026-12-31', ...x }), at = x => reportData(s, q(x), now); assert.deepEqual(E.books(s).members, [{ id, name: 'Vihaan' }]);
  assert.deepEqual([at({ member: id }).total, at({ member: id }).title, at({ member: id }).file], [10000, 'Vihaan', 'Hisaab-Vihaan-December-2026.pdf']); assert.equal(at({ member: 'none' }).total, 560); assert.deepEqual([at({ pay: 'none' }).total, at({ member: id, pay: 'cash' }).count, at({ member: id, pay: 'upi' }).title], [60, 0, 'Vihaan, UPI']); assert.equal(q({ member: '<x>' }).member, null); assert.equal(at({}).total, 10560);
  const e = s.entries[1], save = member => E.applyEdit(s, 'saveEntry', { id: e.id, item: e.item, amount: 500, cat: e.cat, day: e.day, pay: 'cash', member }, now); assert.equal(save(id), 'ok'); assert.equal(at({ member: id }).total, 10500); save('m-made-up'); assert.equal(at({ member: id }).total, 10000);
});
