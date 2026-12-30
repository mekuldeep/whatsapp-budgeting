// Draws the report as an A4 PDF. Mukta holds English, Hindi and the rupee sign; only the letters used go into the file.
import { PDFDocument, rgb } from 'pdf-lib';
import * as fontkit from 'fontkit';

// pdf-lib was written for an older fontkit, which breaks on Hindi. This lets it use the current one.
const adapter = { create(bytes) {
  const f = fontkit.create(bytes), make = f.createSubset.bind(f);
  f.createSubset = () => { const s = make(); s.encodeStream = () => { const h = {}; return { on(e, fn) { h[e] = fn; if (h.data && h.end && !h.started) { h.started = true; queueMicrotask(() => { h.data(s.encode()); h.end(); }); } return this; } }; }; return s; };
  return f;
} };
const hex = h => rgb(...[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
const INK = hex('#14241D'), MUTED = hex('#5A6A62'), GREEN = hex('#0E6B4F'), RED = hex('#B4312A'), AMBER = hex('#F5BE3C'), RULE = hex('#D9E2DD'), TRACK = hex('#E7EEEA'), WHITE = hex('#FFFFFF');
const W = 595.28, H = 841.89, M = 44, RIGHT = W - M, FOOT = 52;
const money = n => (n < 0 ? '-' : '') + '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const printable = s => String(s).replace(/[^\u0020-\u007E\u00A0-\u024F\u0900-\u097F\u2013\u2014\u2018\u2019\u201C\u201D\u2026\u20B9]/g, '').replace(/\s+/g, ' ').trim();

export async function makePdf(d, fonts) {
  const doc = await PDFDocument.create(); doc.registerFontkit(adapter); doc.setTitle(`Hisaab ${[d.title, d.period].filter(Boolean).join(' ')}`); doc.setCreator('Hisaab'); doc.setProducer('Hisaab');
  const reg = await doc.embedFont(fonts.regular, { subset: true }), bold = await doc.embedFont(fonts.bold, { subset: true });
  const seen = new Map(), width = (t, size, f = reg) => { const k = (f === bold ? 'b' : 'r') + t; let w = seen.get(k); if (w === undefined) seen.set(k, w = f.widthOfTextAtSize(t, 1)); return w * size; };
  let page, y;
  const text = (t, x, at, { size = 10, font = reg, color = INK, right, max } = {}) => {
    t = printable(t); if (max && width(t, size, font) > max) { const c = [...new Intl.Segmenter('hi', { granularity: 'grapheme' }).segment(t)].map(s => s.segment); while (c.length > 1 && width(c.join('') + '…', size, font) > max) c.pop(); t = c.join('').trim() + '…'; }
    if (t) page.drawText(t, { x: right ? x - width(t, size, font) : x, y: at, size, font, color }); return width(t, size, font);
  };
  const line = (at, color = RULE, t = 0.7) => page.drawLine({ start: { x: M, y: at }, end: { x: RIGHT, y: at }, thickness: t, color });
  const bar = (x, at, w, h, share, color) => { const round = (len, c) => { const r = h / 2, l = Math.max(len, h); page.drawSvgPath(`M ${r} 0 H ${l - r} A ${r} ${r} 0 0 1 ${l - r} ${h} H ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`, { x, y: at + h, color: c }); }; round(w, TRACK); if (share > 0) round(w * Math.min(share, 1), color); };
  const add = () => { page = doc.addPage([W, H]); y = H - M; };
  const need = h => { if (y - h < FOOT) { add(); return true; } return false; };
  const heading = (t, room = 70) => { need(room); text(t, M, y - 12, { size: 13, font: bold }); y -= 30; };

  add();
  page.drawSvgPath('M 6 0 H 20 A 6 6 0 0 1 26 6 V 20 A 6 6 0 0 1 20 26 H 6 A 6 6 0 0 1 0 20 V 6 A 6 6 0 0 1 6 0 Z', { x: M, y: y + 2, color: GREEN }); text('₹', M + 8.4, y - 17, { size: 17, font: bold, color: AMBER });
  text('Hisaab', M + 34, y - 16.5, { size: 15, font: bold }); text(`Made on ${d.made}`, RIGHT, y - 15, { size: 9.5, color: MUTED, right: true });
  y -= 64; text(d.period, M, y, { size: 25, font: bold, max: RIGHT - M }); y -= 19; text(d.title ? `${d.title} expenses` : 'Expense report', M, y, { size: 11, color: MUTED, max: RIGHT - M }); y -= 26;

  // The three numbers people look for first
  line(y); y -= 22; const third = (RIGHT - M) / 3, facts = [['Total spent', money(d.total), INK]]; if (d.left !== null) facts.push(d.left < 0 ? ['Over budget', money(-d.left), RED] : ['Left in budgets', money(d.left), GREEN]); facts.push([d.count === 1 ? 'Expense' : 'Expenses', String(d.count), INK]);
  facts.forEach(([l, v, c], i) => { text(l, M + third * i, y, { size: 10, color: MUTED }); text(v, M + third * i, y - 26, { size: 21, font: bold, color: c, max: third - 10 }); }); y -= 44; line(y); y -= 28;

  if (d.budgets.length) {
    heading('Budgets');
    for (const b of d.budgets) {
      need(34); const over = b.left < 0, note = b.goal ? `${money(Math.max(b.left, 0))} saved of ${money(b.total)}` : over ? `${money(-b.left)} over` : `${money(b.left)} left`, w = width(note, 10, bold);
      const n = text(b.name, M, y - 8, { size: 10.5, font: bold, max: 170 }); if (!b.goal) text(`${money(b.spent)} of ${money(b.total)}`, M + n + 10, y - 8, { color: MUTED, max: RIGHT - M - n - w - 24 });
      text(note, RIGHT, y - 8, { font: bold, color: over ? RED : GREEN, right: true }); const share = b.goal ? Math.max(b.left, 0) / (b.total || 1) : b.total > 0 ? b.spent / b.total : b.spent ? 1 : 0; bar(M, y - 21, RIGHT - M, 6, share, over ? RED : GREEN); y -= 38;
    }
    y -= 6;
  }
  if (d.spending.length) {
    heading(d.budgets.length ? 'Spending with no budget' : 'Where it went'); const top = d.spending[0][1] || 1;
    for (const [c, v] of d.spending) { need(24); text(c, M, y - 9, { max: 120 }); bar(M + 130, y - 9, 270, 6, v / top, GREEN); text(money(v), RIGHT, y - 9, { font: bold, right: true }); y -= 22; }
    y -= 12;
  }
  // Short lists sit side by side
  const half = (RIGHT - M - 36) / 2, lists = [['Paid by', d.pay.map(([k, v]) => [k, money(v), INK])], ['Family', d.family.map(f => [f.bal > 0 ? `${f.name} owes you` : `You owe ${f.name}`, money(Math.abs(f.bal)), f.bal > 0 ? GREEN : RED])]].filter(x => x[1].length);
  if (lists.length) {
    const tall = 34 + Math.max(...lists.map(x => x[1].length)) * 20; need(tall); const top = y;
    lists.forEach(([title, items], i) => { const x = M + i * (half + 36); let at = top - 12; text(title, x, at, { size: 13, font: bold }); at -= 22; for (const [k, v, c] of items) { const w = width(v, 10, bold); text(k, x, at, { max: half - w - 12 }); text(v, x + half, at, { font: bold, color: c, right: true }); at -= 20; } }); y = top - tall - 14;
  }

  heading('All expenses', Math.min(76 + d.rows.length * 21, 180)); const col = { item: M + 58, cat: M + 250, pay: M + 345 };
  const head = () => { text('Date', M, y - 8, { size: 9, color: MUTED }); text('Item', col.item, y - 8, { size: 9, color: MUTED }); text('Budget', col.cat, y - 8, { size: 9, color: MUTED }); text('Paid by', col.pay, y - 8, { size: 9, color: MUTED }); text('Amount', RIGHT, y - 8, { size: 9, color: MUTED, right: true }); y -= 15; line(y, INK, 0.9); };
  head(); if (d.skipped) { y -= 15; text(`Showing the newest ${d.rows.length} of ${d.count} expenses. Totals include all of them.`, M, y, { size: 9, color: MUTED }); y -= 5; }
  for (const r of d.rows) {
    if (need(22)) head();
    text(r.day, M, y - 14.5, { color: MUTED }); text(printable(r.item) || r.cat, col.item, y - 14.5, { max: 182 }); text(r.cat, col.cat, y - 14.5, { max: 86 }); text(r.pay || 'Not set', col.pay, y - 14.5, { color: r.pay ? INK : MUTED, max: 80 }); text(money(r.amount), RIGHT, y - 14.5, { font: bold, right: true }); y -= 21; line(y, RULE, 0.5);
  }
  if (need(30)) head(); text('Total', M, y - 18, { size: 11, font: bold }); text(money(d.total), RIGHT, y - 18, { size: 11, font: bold, right: true });
  const pages = doc.getPages(); pages.forEach((p, i) => { page = p; text(`Hisaab, ${[d.title, d.period].filter(Boolean).join(', ')}`, M, 28, { size: 8.5, color: MUTED, max: 380 }); text(`Page ${i + 1} of ${pages.length}`, RIGHT, 28, { size: 8.5, color: MUTED, right: true }); });
  return doc.save();
}
