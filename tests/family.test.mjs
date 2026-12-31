import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/core/engine.js';
import { toWhatsApp } from '../src/whatsapp/format.js';
import { reportData } from '../src/core/report.js';
const now = new Date(2026, 11, 29, 12), RP = '9812345678', BP = '9856476548', RM = 'rahul@example.com', BM = 'bhai@example.com';
// Two separate accounts and the post between them, as the service does it. joined: whether the second person has an account yet.
function pair(joined = true, name) {
  const mk = (id, phone, email, n) => Object.assign(E.newState(id, now), { user: { id, phone, email, name: n, welcomed: true } }), a = mk('A', RP, RM, name), b = mk('B', BP, BM, 'Amit'), inbox = { A: [], B: [] }, held = [];
  const ok = r => { for (const x of [...(r.replies || r)]) toWhatsApp(x, { to: 'x', dashboardUrl: 'https://x', siteUrl: 'https://x' }); return r; };
  const carry = () => { for (let n = 0; n < 5; n++) for (const [s, o, phone, email] of [[a, b, RP, RM], [b, a, BP, BM]]) for (const { to, ...ev } of s.outbox.splice(0)) { if (to.email && !joined) { held.push({ ...ev, account: s.user.id, phone, email }); continue; } assert.ok(to.account === o.user.id || to.email === o.user.email); inbox[o.user.id].push(...ok(E.receive(o, { ...ev, account: s.user.id, phone, email }, now))); } };
  const find = (s, r) => (r.find ? { replies: [...r.replies, ...ok(E.found(s, r.find, r.find === BM && joined ? 'B' : r.find === RM ? 'A' : null, now))] } : r), join = () => { joined = true; for (const ev of held.splice(0)) inbox.B.push(...ok(E.receive(b, ev, now))); carry(); };
  const press = (s, title, r) => { const b2 = r.buttons?.find(x => x.title === title) || r.list?.find(x => x.title === title); assert.ok(b2, `no ${title} in ${JSON.stringify(r)}`); const x = ok(E.handleAction(s, b2.id, now)); carry(); return x.replies; };
  return { a, b, inbox, press, join, held, last: k => inbox[k].at(-1), say: (s, m) => { const r = find(s, ok(E.handleText(s, m, now))); carry(); return r.replies; } };
}
function connected() { const p = pair(), { a, b, say, press, last } = p; say(a, 'add my brother ' + BM); const r = say(a, 'rahul'); press(a, 'Send request', r.at(-1)); press(b, 'Accept', last('B')); return p; }

test('adding a person by email, without a bill', () => {
  const { a, b, say, press, last, inbox } = pair(); let r = say(a, 'add my brother'); assert.match(r[0].text, /What is Brother's email\?/); assert.match(say(a, 'bhai@')[0].text, /does not look right/); assert.match(say(a, '98564 76548')[0].text, /need their email, not their number/); assert.match(say(a, RM)[0].text, /your own email/);
  r = say(a, BM.toUpperCase()); assert.match(r[0].text, /What is your name/); r = say(a, 'rahul'); assert.match(r[0].text, /\*Brother\* is on Hisaab. Send a request/); assert.equal(inbox.B.length, 0);
  r = press(a, 'Send request', r[0]); assert.match(r[0].text, /Request sent to \*Brother\*/); assert.match(last('B').text, /\*Rahul\* \(rahul@example.com\) wants to connect with you/); press(b, 'Accept', last('B')); assert.match(last('A').text, /\*Brother\* accepted/); assert.equal(a.family[0].status, 'active'); assert.equal(b.family[0].name, 'Rahul');
  assert.match(press(b, 'Accept', inbox.B[0])[0].text, /no longer active/); assert.equal(b.family.length, 1); assert.match(say(a, 'add ' + BM)[0].text, /already connected with Brother/);
  const q = pair(true, 'Rahul'); r = q.say(q.a, 'add someone ' + BM); q.say(q.a, 'yes'); q.press(q.b, 'Decline', q.last('B')); assert.match(q.last('A').text, /declined your request/); assert.equal(q.a.family.length, 0); assert.equal(q.b.family.length, 0); q.say(q.a, 'family'); q.press(q.a, 'Split a bill', q.say(q.a, 'family')[0]); q.say(q.a, 'cancel'); assert.equal(q.a.pending, null);
});
test('splitting with an email that has an account but is not connected', () => {
  const { a, b, say, press, last } = pair(true, 'Rahul'); for (const name of ['Food', 'Travel']) E.saveBudget(a, { name, amount: 9000 }, now); let r = say(a, 'dinner 800 upi'); r = press(a, 'Split', r[0]); assert.match(r[0].text, /Who do you want to split it with\? Type their email/); r = say(a, BM); assert.match(r[0].text, /Dinner: ₹800\*\nHow much is bhai@example.com's part/); r = press(a, 'Half', r[0]); assert.match(r[0].text, /is on Hisaab, but you are not connected yet/); assert.equal(b.invites.length, 0);
  r = press(a, 'Send request', r[0]); assert.match(r[0].text, /Request sent to \*bhai\*[\s\S]*when they accept/); assert.equal(a.entries[0].amount, 800); assert.equal(b.entries.length, 0); assert.match(last('B').text, /\*Rahul\* \(rahul@example.com\) wants to split a bill with you: dinner\nYour part: \*₹400\* of ₹800/);
  r = say(a, 'taxi 200 upi'); r = press(a, 'Split', r[0]); assert.deepEqual(r[0].list.map(x => x.title), ['bhai', '+ Someone new']); r = press(a, 'bhai', r[0]); r = press(a, 'Full amount', r[0]); assert.match(r[0].text, /has not accepted your request yet. Send this when they do/); press(a, 'Yes, send', r[0]); assert.equal(b.entries.length, 0);
  press(b, 'Accept', last('B')); assert.match(last('A').text, /\*Amit\* accepted your request.\nYour split of \*₹400\* for dinner is sent.\nYour split of \*₹200\* for taxi is sent.\nAmit: owes you ₹600/); assert.deepEqual(b.entries.map(e => e.amount), [400, 200]); assert.deepEqual(a.entries.map(e => e.amount), [400]); assert.equal(b.family[0].bal, -600);
  r = say(a, 'lunch 100 upi'); r = press(a, 'Split', r[0]); r = say(a, BM); r = press(a, 'Half', r[0]); assert.match(r[0].text, /Send this to Amit\?/); press(a, 'Yes, send', r[0]); assert.equal(b.entries.at(-1).amount, 50); // now connected: it goes at once
});
test('splitting with an email that is not on Hisaab gives an invite link', () => {
  const p = pair(false, 'Rahul'), { a, b, say, press, last, held } = p; let r = say(a, 'split 1000 dinner with Priya ' + BM); assert.match(r[0].text, /Priya's part: \*₹500\*[\s\S]*Priya is not on Hisaab yet. Get a link/); assert.equal(a.entries.length, 0); r = press(a, 'Get invite link', r[0]); assert.match(r[0].text, /\*Priya\* is not on Hisaab yet. Share this link to invite them:\n\{link\}/); assert.match(r[0].join.code, /^[0-9a-f]{16}$/); assert.equal(a.entries[0].amount, 1000); assert.equal(held.length, 1); assert.equal(held[0].code, r[0].join.code);
  assert.match(say(a, 'family')[0].text, /\*Priya\* \(bhai@example.com\)\nInvite link not used yet/); assert.equal(say(a, 'add ' + BM)[0].join.code, r[0].join.code); // asking again gives the same link
  p.join(); assert.match(last('B').text, /wants to split a bill with you: dinner/); press(b, 'Accept', last('B')); assert.equal(b.entries[0].amount, 500); assert.equal(a.entries[0].amount, 500); assert.match(last('A').text, /\*Priya\* accepted/);
  const w = toWhatsApp(r[0], { to: 'x', siteUrl: 'https://h.example' })[0].interactive; assert.equal(w.type, 'cta_url'); assert.ok(w.body.text.includes('https://h.example/#join=' + r[0].join.code)); assert.ok(!w.body.text.includes('{link}')); assert.match(w.action.parameters.url, /^https:\/\/wa\.me\/\?text=/);
  const q = pair(false, 'Rahul'); r = q.say(q.a, 'add ' + BM); assert.ok(r[0].join); assert.match(r[0].text, /Share this link/);
});
test('a waiting split is dropped when the bill changes, the person is removed, or they decline', () => {
  const start = () => { const p = pair(true, 'Rahul'); p.say(p.a, 'dinner 800 upi'); p.say(p.a, 'split dinner with ' + BM); p.say(p.a, 'yes'); assert.equal(p.a.family[0].wait.length, 1); return p; };
  let p = start(); p.a.entries = []; p.press(p.b, 'Accept', p.last('B')); assert.match(p.last('A').text, /accepted[\s\S]*was not sent, because/); assert.equal(p.b.entries.length, 0); assert.equal(p.a.family[0].bal, 0);
  p = start(); p.press(p.b, 'Decline', p.last('B')); assert.match(p.last('A').text, /declined your request. Your bill has not changed/); assert.equal(p.a.entries[0].amount, 800);
  p = start(); p.say(p.a, 'remove bhai'); p.say(p.a, 'yes'); assert.equal(p.a.family.length, 0); p.press(p.b, 'Accept', p.last('B')); assert.equal(p.b.family.length, 0); assert.equal(p.b.entries.length, 0); // nobody is left half connected
  p = start(); p.say(p.b, 'add ' + RM); p.say(p.b, 'yes'); p.press(p.b, 'Accept', p.inbox.B[0]); assert.equal(p.a.family.length, 1); assert.equal(p.b.family.length, 1); assert.equal(p.b.entries[0].amount, 400); // both asked each other
  const s = pair(true, 'Rahul'); for (let i = 0; i < 30; i++) { E.handleText(s.a, 'add someone', now); E.found(s.a, E.handleText(s.a, `x${i}@example.org`, now).find, null, now); s.a.family = []; s.a.outbox = []; } s.say(s.a, 'add someone'); assert.match(s.say(s.a, 'y@example.org')[0].text, /many emails today/);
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
  const { a, b, say } = connected(); for (const type of ['share', 'note', 'claim', 'settled', 'refuse', 'left', 'accepted']) assert.deepEqual(E.receive(b, { id: 'z' + type, type, account: 'C', name: 'X', amount: 5, total: 5, note: 'hi', code: 'nope' }, now), []); assert.equal(b.entries.length, 0); b.outbox = [];
  say(b, 'create a Gym budget'); say(a, 'dinner 200 upi'); say(a, 'send 50% to bhai'); say(a, 'yes'); say(b, '900'); assert.equal(E.findBudget(b, 'Gym').amount, 900);
  say(b, 'mute rahul'); const n = say(a, 'family'); assert.match(n[0].text, /\*Brother\* \(bhai@example.com\)\nConnected, owes you ₹100/); assert.match(say(a, 'remove bhai')[0].text, /^Do you want to remove \*Brother\*\?\nBrother still owes you ₹100. That record will be deleted\.$/); say(a, 'yes'); assert.equal(a.family.length, 0); assert.equal(b.family.length, 0); assert.equal(b.entries.length, 1);
});
test('ordinary messages are still ordinary', () => {
  const { a, say } = connected(); for (const m of ['sent 1000 to bhai', 'paid 500 to rahul', 'add 120 to coffee', 'gave 100 to mom', 'gift for brother 700', 'family dinner 900']) { const n = a.entries.length; say(a, m); assert.equal(a.entries.length, n + 1, m); say(a, 'no thanks'); }
  const s = E.newState('x', now); for (const m of ['add a Food budget of 5000', 'move 500 from Food to Trip', 'show all upi payments', 'delete all budgets']) { E.handleText(s, m, now); assert.ok(!/^fam/.test(s.pending?.type || ''), m); }
  const r = E.handleText(E.newState('y', now), 'split 50% with bhai', now); assert.match(r.replies.at(-1).text, /not connected with you yet. What is Bhai's email|not connected with you yet/);
});

test('a send or split message is never saved as an expense, and asks for what is missing', () => {
  const setup = (...pre) => { const p = connected(); for (const m of ['coffee 60 upi', ...pre]) p.say(p.a, m); p.a.pending = null; p.n = p.a.entries.length; return p; };
  for (const m of ['from 8000 elecrticity bill send 4000 to brother', '8000 elecrticity bill send 4000 to brother', 'from 8000 electricity bill send 4K to borther', '8000 bijli bill bhai ko 4000 bhejo', 'send 50% of 8000 rent to bhai']) {
    const { a, b, say, press, n } = setup(), r = say(a, m); assert.match(r[0].text, /: ₹8,000\*[\s\S]*Brother[\s\S]*₹4,000/, m); assert.equal(a.entries.length, n, m); assert.equal(b.entries.length, 0); const x = press(a, r[0].buttons[0].title, r[0]); assert.match(x[0].text, /Sent to Brother|Brother ko bhej diya/); assert.equal(a.entries.length, n + 1); assert.equal(a.entries.at(-1).amount, 4000, m); assert.equal(b.entries[0].amount, 4000, m); assert.ok(!/send|8000|bhejo/.test(a.entries.at(-1).item), a.entries.at(-1).item);
  }
  let p = setup('dinner 5000 upi'), r = p.say(p.a, 'got it send 4000 to bhai'); assert.match(r[0].text, /Dinner: ₹5,000/); r = p.press(p.a, 'Another expense', r[0]); assert.match(r[0].text, /Which expense is this ₹4,000 for/); assert.deepEqual(r[0].list.map(x => x.title), ['Dinner', '+ New expense']); assert.equal(p.a.entries.length, p.n);
  p = setup(); r = p.say(p.a, '8000 electricity bill send 4K to kuldeep'); assert.match(r[0].text, /\*Kuldeep\* is not connected with you yet. Type their email, or choose someone/); r = p.press(p.a, 'Brother', r[0]); assert.match(r[0].text, /Electricity Bill: ₹8,000/); assert.equal(p.a.entries.length, p.n);
  p = setup(); r = p.say(p.a, 'send 4000 of gym to bhai'); assert.match(r[0].text, /What was the total/); r = p.say(p.a, '9000'); assert.match(r[0].text, /Gym: ₹9,000\*\nYour part: ₹5,000/); p.say(p.a, 'yes'); assert.equal(p.b.entries[0].amount, 4000);
  p = setup(); E.saveBudget(p.a, { name: 'Coffee', amount: 5000 }, now); E.saveBudget(p.a, { name: 'Trip', amount: 5000 }, now); r = p.say(p.a, 'send 500 from Coffee to Trip'); assert.match(r[0].text, /Move \*₹500\* from Coffee to Trip/);
});
test('splitting with buttons only', () => {
  const { a, b, say, press, last } = connected(); let r = say(a, 'dinner 1000 upi'); a.pending = null; E.saveBudget(a, { name: 'Food', amount: 5000 }, now); r = say(a, 'lunch 800 upi'); assert.deepEqual(r[0].buttons.map(x => x.title), ['Undo', 'Change budget', 'Split']);
  r = press(a, 'Split', r[0]); r = press(a, 'Brother', r[0]); assert.match(r[0].text, /Lunch: ₹800\*\nHow much is Brother's part/); r = press(a, 'Half', r[0]); assert.match(r[0].text, /Send this to Brother/); press(a, 'Yes, send', r[0]); assert.equal(b.entries[0].amount, 400); assert.match(last('B').text, /shared an expense with you: lunch/);
  r = say(a, 'split'); assert.match(r[0].text, /Which expense do you want to split/); r = press(a, 'Dinner', r[0]); r = press(a, 'Brother', r[0]); r = say(a, '30%'); say(a, 'yes'); assert.equal(b.entries[1].amount, 300); r = say(a, 'i want to split'); r = press(a, '+ New expense', r[0]); r = say(a, 'taxi 600'); r = press(a, 'Brother', r[0]); r = press(a, 'Full amount', r[0]); press(a, 'Yes, send', r[0]); assert.equal(b.entries[2].amount, 600);
  const s = E.newState('n', now); assert.match(E.handleText(s, 'split', now).replies.at(-1).text, /Type its name and total/); for (const m of ['split ac 30000', 'share market 5000']) { E.handleText(s, m, now); assert.match(s.entries.at(-1).item, /ac|market/); }
});

test('asking who is connected shows the member list', () => {
  const { a, say } = connected(); for (const m of ['tell me all connected family member', 'all members', 'family', 'show my family members', 'who is connected', 'how can i check all connected members', 'mere family members dikhao', 'kaun kaun juda hai', 'परिवार दिखाओ']) assert.match(say(a, m)[0].text, /\*Brother\* \(bhai@example.com\)\n(Connected|Juda hua|जुड़े हुए)/, m);
  const n = a.entries.length; say(a, 'family dinner 900'); assert.equal(a.entries.length, n + 1); a.pending = null; const r = say(a, 'remove bhai'); assert.deepEqual(r[0].buttons.map(b => b.title), ['Yes, remove', 'No, keep']); say(a, 'no'); assert.equal(a.family.length, 1);
});
test('lists show who an expense was split with', () => {
  const { a, b, say, press, last } = connected(); say(a, 'dinner 1500 upi'); say(a, 'split dinner with bhai'); say(a, 'yes'); say(b, 'coffee 60 upi');
  const seen = say(b, 'let me know my all expenses ?')[0].text; assert.match(seen, /29 Dec: dinner \(to Rahul\) · \*₹750\*/); assert.match(seen, /29 Dec: coffee · \*₹60\*/); assert.match(say(a, 'show all my expenses')[0].text, /dinner \(split with Brother\) · \*₹750\*/); assert.match(say(b, 'मेरे सारे खर्च दिखाओ')[0].text, /dinner \(Rahul को\)/);
  assert.equal(E.books(b).entries.find(e => e.item === 'dinner').split, ' (to Rahul)'); assert.equal(b.entries.find(e => e.item === 'dinner').split, undefined); assert.ok(reportData(b, { from: '2026-12-01', to: '2026-12-31' }, now).rows.some(r => r.item === 'Dinner (to Rahul)'));
  say(b, 'remove rahul'); say(b, 'yes'); assert.match(say(b, 'show all my expenses')[0].text, /dinner \(to Rahul\)/); // the name stays after they are removed
  const p = connected(); p.say(p.a, 'dinner 1500 upi'); p.say(p.a, 'split dinner with bhai'); p.say(p.a, 'yes'); p.press(p.b, 'Not mine', p.last('B')); assert.doesNotMatch(p.say(p.a, 'show all my expenses')[0].text, /split with/);
});
