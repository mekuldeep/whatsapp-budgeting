import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/core/engine.js';
import { toWhatsApp } from '../src/whatsapp/format.js';
const now = new Date(2026, 11, 29, 12), RP = '9812345678', BP = '9856476548';
// Two separate accounts and the post between them, as the service does it.
function pair() {
  const mk = (id, phone) => Object.assign(E.newState(id, now), { user: { id, phone, welcomed: true } }), a = mk('A', RP), b = mk('B', BP), inbox = { A: [], B: [] };
  const ok = r => { for (const x of [...(r.replies || r)]) toWhatsApp(x, { to: 'x', dashboardUrl: 'https://x' }); return r; };
  const carry = () => { for (let n = 0; n < 5; n++) for (const [s, o, phone] of [[a, b, RP], [b, a, BP]]) for (const { to, ...ev } of s.outbox.splice(0)) { assert.ok(to.account === o.user.id || to.phone === o.user.phone); inbox[o.user.id].push(...ok(E.receive(o, { ...ev, account: s.user.id, phone }, now))); } };
  const T = (s, m) => { const r = ok(E.handleText(s, m, now)); carry(); return r.replies.map(x => x.text).join('\n'); };
  const press = (s, title, r) => { const b2 = r.buttons?.find(x => x.title === title) || r.list?.find(x => x.title === title); assert.ok(b2, `no ${title} in ${JSON.stringify(r)}`); const x = ok(E.handleAction(s, b2.id, now)); carry(); return x.replies; };
  return { a, b, inbox, T, press, last: k => inbox[k].at(-1), say: (s, m) => { const r = ok(E.handleText(s, m, now)); carry(); return r.replies; } };
}
function connected() { const p = pair(), { a, b, say, press, last } = p; say(a, 'add my brother 9856476548 in this chat'); const r = say(a, 'rahul'); press(a, 'Send invite', r.at(-1)); press(b, 'Accept', last('B')); return p; }

test('adding a member: number, name, invite, accept', () => {
  const { a, b, say, press, last, inbox } = pair(); let r = say(a, 'add my brother 9856476548 in this chat'); assert.match(r[0].text, /What is your name\? Brother will see it/); r = say(a, 'rahul'); assert.match(r[0].text, /Invite \*Brother\* \(98564 76548\)/);
  assert.equal(inbox.B.length, 0); r = press(a, 'Send invite', r[0]); assert.match(r[0].text, /Invite sent to \*Brother\*/); assert.match(last('B').text, /\*Rahul\* \(98123 45678\) wants to add you/);
  assert.match(say(a, 'send 50 percent to bhai')[0].text, /not accepted|Which expense/); press(b, 'Accept', last('B')); assert.match(last('A').text, /\*Brother\* accepted/); assert.equal(a.family[0].status, 'active'); assert.equal(b.family[0].name, 'Rahul');
  assert.match(press(b, 'Accept', inbox.B[0])[0].text, /no longer active/); assert.equal(b.family.length, 1); assert.match(say(a, 'add bhai 98564-76548')[0].text, /already in your family/); assert.match(say(a, 'add my sister 9812345678')[0].text, /your own number/);
});
test('adding step by step, wrong numbers, and declining', () => {
  const { a, b, say, press, last } = pair(); let r = say(a, 'add family member'); assert.match(r[0].text, /Type their name and WhatsApp number/); assert.match(say(a, '98564')[0].text, /does not look right/); r = say(a, 'Priya'); assert.match(r[0].text, /Priya's 10-digit/); r = say(a, '+91 98564 76548'); r = say(a, 'Rahul'); assert.match(r[0].text, /Invite \*Priya\*/);
  say(a, 'yes'); press(b, 'Decline', last('B')); assert.match(last('A').text, /Priya declined/); assert.equal(a.family.length, 0); assert.equal(b.family.length, 0); say(a, 'add family member'); say(a, 'cancel'); assert.equal(a.pending, null);
  say(a, 'add family member'); say(a, 'coffee 120'); assert.equal(a.entries.length, 1);
});
test('sharing half, with a message, and who owes whom', () => {
  const { a, b, say, press, last } = connected(); say(a, 'electricity bill 5000'); let r = say(a, 'send 50 percent to bhai, message: please pay by Friday'); assert.match(r[0].text, /Electricity Bill: ₹5,000\*\nYour part: ₹2,500\nBrother's part: \*₹2,500\*\nMessage: “please pay by Friday”\n\nSend this to Brother\?/); assert.equal(a.entries[0].amount, 5000);
  r = press(a, 'Yes, send', r[0]); assert.match(r[0].text, /Sent to Brother[\s\S]*Your part: ₹2,500[\s\S]*Brother owes you ₹2,500/); assert.equal(a.entries[0].amount, 2500); assert.equal(b.entries[0].amount, 2500); assert.equal(b.entries[0].item, 'electricity bill'); assert.equal(b.entries[0].cat, 'Bills');
  assert.match(last('B').text, /\*Rahul\* shared an expense with you: electricity bill\nYour part: \*₹2,500\* of ₹5,000\nRahul says: “please pay by Friday”/); assert.match(last('B').text, /You owe Rahul ₹2,500/); assert.equal(a.family[0].bal, 2500); assert.equal(b.family[0].bal, -2500);
  press(b, 'Reply', last('B')); say(b, 'ok, friday pakka'); assert.match(last('A').text, /\*Brother\*: “ok, friday pakka”/); assert.match(say(a, 'how much does bhai owe me')[0].text, /Brother: owes you ₹2,500/); assert.match(say(b, 'who do i owe')[0].text, /Rahul: you owe ₹2,500/);
  say(b, 'i paid rahul back'); assert.match(last('A').text, /says they paid you back \*₹2,500\*/); press(a, 'Yes, received', last('A')); assert.equal(a.family[0].bal, 0); assert.equal(b.family[0].bal, 0); assert.match(last('B').text, /confirmed your payment of \*₹2,500\*/);
});
test('other ways to share', () => {
  const ways = [['split equally with bhai', 500], ['bhai ko 300 bhejo', 300], ['share 25% with brother', 250], ['share this with bhai', 500], ['50 percent bhai ko bhejo', 500], ['आधा भाई को भेजो', 500], ['send 400 to bhai', 400], ['assign this to bhai', 1000]];
  for (const [m, want] of ways) { const { a, b, say } = connected(); say(a, 'dinner 1000 upi'); say(a, m); say(a, 'yes'); assert.equal(b.entries[0]?.amount, want, m); assert.equal(a.entries.reduce((t, e) => t + e.amount, 0), 1000 - want, m); }
  const { a, b, say, press } = connected(); say(a, 'rent 8000 upi'); say(a, 'chai 20 upi'); say(a, 'share 50% of rent with bhai'); say(a, 'yes'); assert.equal(b.entries[0].amount, 4000); say(a, 'split 5000 electricity bill with bhai'); say(a, 'yes'); assert.equal(b.entries[1].amount, 2500); assert.equal(a.entries.at(-1).amount, 2500);
  let r = say(a, 'share gym with bhai'); assert.match(r[0].text, /can't find an expense called gym/); r = say(a, 'send 90000 to bhai'); assert.match(r[0].text, /Which expense is this ₹90,000 for/); r = say(a, 'share electricity bill with bhai'); assert.match(r[0].text, /Send this to Brother/); r = press(a, 'Add a message', r[0]); r = say(a, 'jaldi *dena*'); assert.match(r[0].text, /“jaldi dena”/); say(a, 'yes'); assert.equal(b.entries[2].amount, 1250);
});
test('not mine, undo, and repeats keep both books right', () => {
  const p = connected(), { a, b, say, press, last, inbox } = p; say(a, 'dinner 1000 upi'); say(a, 'send 50% to bhai'); say(a, 'yes'); press(b, 'Not mine', last('B')); assert.equal(b.entries.length, 0); assert.equal(a.entries[0].amount, 1000); assert.equal(a.family[0].bal, 0); assert.equal(b.family[0].bal, 0); assert.match(last('A').text, /not theirs. ₹500 is back/); press(b, 'Not mine', inbox.B.at(-1)); assert.equal(a.entries[0].amount, 1000);
  say(a, 'send 50% to bhai'); say(a, 'yes'); say(a, 'undo'); assert.equal(a.entries[0].amount, 1000); assert.equal(b.entries.length, 0); assert.match(last('B').text, /took back dinner/); assert.equal(a.family[0].bal, 0); assert.equal(b.family[0].bal, 0);
  say(a, 'assign this to bhai'); say(a, 'yes'); assert.equal(a.entries.length, 0); press(b, 'Not mine', last('B')); assert.equal(a.entries[0].amount, 1000);
  const ev = { id: 'same-event', type: 'share', account: 'A', name: 'Rahul', share: 's1', item: 'x', cat: 'Food', amount: 10, total: 20 }; assert.equal(E.receive(b, ev, now).length, 1); assert.equal(E.receive(b, ev, now).length, 0); assert.equal(b.entries.length, 1); say(b, 'undo'); assert.equal(b.entries.length, 0); assert.equal(b.family[0].bal, 0);
});
test('strangers cannot reach an account, and an open question survives', () => {
  const { a, b, say } = connected(); for (const type of ['share', 'note', 'claim', 'settled', 'refuse', 'left', 'accepted']) assert.deepEqual(E.receive(b, { id: 'z' + type, type, account: 'C', name: 'X', amount: 5, total: 5, note: 'hi', code: 'nope' }, now), []); assert.equal(b.entries.length, 0);
  say(b, 'create a Gym budget'); say(a, 'dinner 200 upi'); say(a, 'send 50% to bhai'); say(a, 'yes'); say(b, '900'); assert.equal(E.findBudget(b, 'Gym').amount, 900);
  say(b, 'mute rahul'); const n = say(a, 'family'); assert.match(n[0].text, /\*Brother\* \(98564 76548\)\nConnected, owes you ₹100/); assert.match(say(a, 'remove bhai')[0].text, /^Do you want to remove \*Brother\*\?\nBrother still owes you ₹100. That record will be deleted\.$/); say(a, 'yes'); assert.equal(a.family.length, 0); assert.equal(b.family.length, 0); assert.equal(b.entries.length, 1);
});
test('ordinary messages are still ordinary', () => {
  const { a, say } = connected(); for (const m of ['sent 1000 to bhai', 'paid 500 to rahul', 'add 120 to coffee', 'gave 100 to mom', 'gift for brother 700', 'family dinner 900']) { const n = a.entries.length; say(a, m); assert.equal(a.entries.length, n + 1, m); say(a, 'no thanks'); }
  const s = E.newState('x', now); for (const m of ['add a Food budget of 5000', 'move 500 from Food to Trip', 'show all upi payments', 'delete all budgets']) { E.handleText(s, m, now); assert.ok(!/^fam/.test(s.pending?.type || ''), m); }
  const r = E.handleText(E.newState('y', now), 'split 50% with bhai', now); assert.match(r.replies.at(-1).text, /Add them to your family first/);
});

test('a send or split message is never saved as an expense, and asks for what is missing', () => {
  const setup = (...pre) => { const p = connected(); for (const m of ['coffee 60 upi', ...pre]) p.say(p.a, m); p.a.pending = null; p.n = p.a.entries.length; return p; };
  for (const m of ['from 8000 elecrticity bill send 4000 to brother', '8000 elecrticity bill send 4000 to brother', 'from 8000 electricity bill send 4K to borther', '8000 bijli bill bhai ko 4000 bhejo', 'send 50% of 8000 rent to bhai']) {
    const { a, b, say, press, n } = setup(), r = say(a, m); assert.match(r[0].text, /: ₹8,000\*[\s\S]*Brother[\s\S]*₹4,000/, m); assert.equal(a.entries.length, n, m); assert.equal(b.entries.length, 0); const x = press(a, r[0].buttons[0].title, r[0]); assert.match(x[0].text, /Sent to Brother|Brother ko bhej diya/); assert.equal(a.entries.length, n + 1); assert.equal(a.entries.at(-1).amount, 4000, m); assert.equal(b.entries[0].amount, 4000, m); assert.ok(!/send|8000|bhejo/.test(a.entries.at(-1).item), a.entries.at(-1).item);
  }
  let p = setup('dinner 5000 upi'), r = p.say(p.a, 'got it send 4000 to bhai'); assert.match(r[0].text, /Dinner: ₹5,000/); r = p.press(p.a, 'Another expense', r[0]); assert.match(r[0].text, /Which expense is this ₹4,000 for/); assert.deepEqual(r[0].list.map(x => x.title), ['Dinner', '+ New expense']); assert.equal(p.a.entries.length, p.n);
  p = setup(); r = p.say(p.a, '8000 electricity bill send 4K to kuldeep'); assert.match(r[0].text, /\*Kuldeep\* is not in your family list. Who do you want to split it with/); r = p.press(p.a, 'Brother', r[0]); assert.match(r[0].text, /Electricity Bill: ₹8,000/); assert.equal(p.a.entries.length, p.n);
  p = setup(); r = p.say(p.a, 'send 4000 of gym to bhai'); assert.match(r[0].text, /What was the total/); r = p.say(p.a, '9000'); assert.match(r[0].text, /Gym: ₹9,000\*\nYour part: ₹5,000/); p.say(p.a, 'yes'); assert.equal(p.b.entries[0].amount, 4000);
  p = setup(); E.saveBudget(p.a, { name: 'Coffee', amount: 5000 }, now); E.saveBudget(p.a, { name: 'Trip', amount: 5000 }, now); r = p.say(p.a, 'send 500 from Coffee to Trip'); assert.match(r[0].text, /Move \*₹500\* from Coffee to Trip/);
});
test('splitting with buttons only', () => {
  const { a, b, say, press, last } = connected(); let r = say(a, 'dinner 1000 upi'); a.pending = null; E.saveBudget(a, { name: 'Food', amount: 5000 }, now); r = say(a, 'lunch 800 upi'); assert.deepEqual(r[0].buttons.map(x => x.title), ['Undo', 'Change budget', 'Split with family']);
  r = press(a, 'Split with family', r[0]); assert.match(r[0].text, /Lunch: ₹800\*\nHow much is Brother's part/); r = press(a, 'Half', r[0]); assert.match(r[0].text, /Send this to Brother/); press(a, 'Yes, send', r[0]); assert.equal(b.entries[0].amount, 400); assert.match(last('B').text, /shared an expense with you: lunch/);
  r = say(a, 'split'); assert.match(r[0].text, /Which expense do you want to split/); r = press(a, 'Dinner', r[0]); r = say(a, '30%'); say(a, 'yes'); assert.equal(b.entries[1].amount, 300); r = say(a, 'i want to split'); r = press(a, '+ New expense', r[0]); r = say(a, 'taxi 600'); r = press(a, 'Full amount', r[0]); press(a, 'Yes, send', r[0]); assert.equal(b.entries[2].amount, 600);
  const s = E.newState('n', now); assert.match(E.handleText(s, 'split', now).replies.at(-1).text, /family first/); for (const m of ['split ac 30000', 'share market 5000']) { E.handleText(s, m, now); assert.match(s.entries.at(-1).item, /ac|market/); }
});

test('asking who is connected shows the member list', () => {
  const { a, say } = connected(); for (const m of ['tell me all connected family member', 'all members', 'family', 'show my family members', 'who is connected', 'how can i check all connected members', 'mere family members dikhao', 'kaun kaun juda hai', 'परिवार दिखाओ']) assert.match(say(a, m)[0].text, /\*Brother\* \(98564 76548\)\n(Connected|Juda hua|जुड़े हुए)/, m);
  const n = a.entries.length; say(a, 'family dinner 900'); assert.equal(a.entries.length, n + 1); a.pending = null; const r = say(a, 'remove bhai'); assert.deepEqual(r[0].buttons.map(b => b.title), ['Yes, remove', 'No, keep']); say(a, 'no'); assert.equal(a.family.length, 1);
});
