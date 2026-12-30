import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/core/engine.js';
import { toWhatsApp, ICE_BREAKERS } from '../src/whatsapp/format.js';
import { readFile } from 'node:fs/promises';
const now = new Date(2026, 11, 29, 12), opt = { to: '919000000000', dashboardUrl: 'https://example.com/dashboard' , fileId: '1234567890'};

// Talks to the bot in three languages, taps every button and row it offers, and checks that WhatsApp could send each reply.
test('everything the bot can say or show fits WhatsApp', () => {
  const says = ['hi', 'send my report', 'excel of last month', 'split', 'send 4000 to bhai', '8000 bill send 4000 to rohan', 'lunch 90 upi', 'cofee budget', 'budget name budget', 'how much left in rent budget', 'fod ka budget 900', 'help', 'coffee 120', '150 food', 'xyz 90', 'lunch 180, auto 90', '500', 'create a budget', 'create a new fund called Gym', 'Create a Food budget of 5000', 'set food budget to 100', 'summary this week', 'what is the summary of last week this month', 'how much is left', 'food budget', 'month end summary', 'transfer budget', 'move 99999 from Food to Trip', 'move 500 from Food to New Laptop', 'delete food budget', 'can i afford a 4K sony headphone ?', 'can i afford food for 90000', 'should i buy a tv', 'can i spend 10 on food', 'okay thanks', 'good morning', '👍', 'chai 20 upi', 'cash', 'show me all UPI payments', 'show all payments', 'lunch 100 and coffee 20', 'upi summary', 'coffee 900000', 'last 10 expenses', 'delete lunch', 'delete all expenses', 'dinner', 'delete all budgets', 'delete budget', 'reset food budget', 'reset all budgets', 'reset', 'rename budget', 'rename Food', 'rename Food to Meals', 'rename Nope to X', 'undo', 'change to Food', 'dashboard', 'salary 50000 received', 'blah blah blah', 'chai pe 50 rupaye kharch hue', 'transfer karo', 'Coffee ka budget banao', 'चाय पर 20 रुपये', 'इस महीने कितना खर्च हुआ', 'बजट ट्रांसफर', 'डैशबोर्ड', 'मदद', 'कॉफी का बजट बनाओ'];
  const fresh = [() => E.newState('n', now), () => E.sampleState(now), () => { const s = E.sampleState(now); for (let i = 0; i < 40; i++) E.saveBudget(s, { name: 'Long budget name no ' + i, amount: 123456.78 }, now); return s; }];
  let sent = 0; const kinds = new Set();
  const check = (s, replies, depth) => { for (const r of E.compact(replies)) { for (const m of toWhatsApp(r, opt)) { sent++; kinds.add(m.interactive?.type || m.type); } if (depth) for (const b of [...(r.buttons || []), ...(r.list || [])]) { const c = structuredClone(s); check(c, E.handleAction(c, b.id, now).replies, depth - 1); } } };
  for (const make of fresh) for (const t of says) { const s = make(), r = E.handleText(s, t, now); check(s, [...r.replies, ...(r.fallback ? [r.fallback] : [])], 3); }
  for (const x of [{ intent: 'bill', shop: 'A very long shop name in the main market road of the city', amount: 450, unclear: true }, { intent: 'bill' }, { intent: 'bill', shop: 'Cafe', amount: 99 }]) { const s = E.sampleState(now); check(s, E.handleIntent(s, x, now).replies, 2); }
  assert.ok(sent > 1000, String(sent)); assert.deepEqual([...kinds].sort(), ['button', 'cta_url', 'document', 'list', 'text']);
});
test('a rule that WhatsApp would refuse is caught', () => {
  assert.throws(() => toWhatsApp({ text: 'a', buttons: [1, 2, 3, 4].map(i => ({ id: 'x' + i, title: 't' + i })) }, opt)); assert.throws(() => toWhatsApp({ text: 'a', buttons: [{ id: 'a', title: 'A name that is far too long' }] }, opt));
});
test('long text is split, and the welcome joins the first reply', () => {
  assert.equal(toWhatsApp({ text: 'line\n'.repeat(400), buttons: [{ id: 'a', title: 'A' }] }, opt).length, 2);
  const s = E.newState('n', now), r = E.compact(E.handleText(s, 'chai 20', now).replies); assert.equal(r.length, 1); assert.match(r[0].text, /Welcome[\s\S]*Noted/); assert.ok(r[0].buttons);
});
test('conversation starters fit, and the page shows the same ones', async () => {
  assert.ok(ICE_BREAKERS.length <= 4 && ICE_BREAKERS.every(x => x.length <= 80 && !/\p{Extended_Pictographic}/u.test(x)));
  const page = await readFile(new URL('../public/app.js', import.meta.url), 'utf8'); for (const x of ICE_BREAKERS) assert.ok(page.includes(`'${x}'`), x);
});
