import { rupees } from './engine.js';
export const $ = i => document.getElementById(i);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const el = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
export const calm = matchMedia('(prefers-reduced-motion:reduce)');
const EASE = 'cubic-bezier(.2,.8,.2,1)';
export const move = (n, frames, ms = 280, o = {}) => (calm.matches ? null : n.animate(frames, { duration: ms, easing: EASE, ...o }));

// Each budget keeps one banknote colour; anything without a budget is grey.
export const colorOf = (state, name) => { const i = state?.budgets.findIndex(b => b.name.toLowerCase() === String(name).toLowerCase()) ?? -1; return i < 0 ? 'var(--n9)' : `var(--n${i % 7})`; };

export function count(n, to) { // numbers roll to their new value
  const from = n._v ?? to; n._v = to; cancelAnimationFrame(n._r);
  if (from === to || calm.matches || document.hidden) { n.textContent = rupees(to); return; }
  const t0 = performance.now(), whole = to % 1 === 0;
  const step = t => { const k = Math.min(1, (t - t0) / 700), v = from + (to - from) * (1 - (1 - k) ** 3); n.textContent = rupees(k < 1 && whole ? Math.round(v) : v); if (k < 1) n._r = requestAnimationFrame(step); };
  n._r = requestAnimationFrame(step); n.textContent = rupees(from);
}
// Keeps list rows in place between updates, so only what changed moves.
export function keyed(box, items, make, update, { flash } = {}) {
  const first = !box._keys, had = box._keys || new Map(), now = new Map(), was = new Map([...had].map(([k, n]) => [k, n.getBoundingClientRect().top]));
  let at = box.firstElementChild;
  for (const it of items) {
    const old = had.get(it.id), n = old || make(it); now.set(it.id, n);
    if (n === at) at = at.nextElementSibling; else box.insertBefore(n, at);
    update(n, it);
  }
  for (const [k, n] of had) if (!now.has(k)) n.remove();
  box._keys = now;
  if (first || calm.matches) return;
  for (const [k, n] of now) {
    if (was.has(k)) { const d = was.get(k) - n.getBoundingClientRect().top; if (Math.abs(d) > 1) move(n, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], 380); }
    else { move(n, [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], 380); if (flash) { n.classList.add('flash'); setTimeout(() => n.classList.remove('flash'), 1700); } }
  }
}
// Sets a width after the first paint, so a bar grows instead of appearing full.
export const grow = (n, prop, v) => { if (n._g) n.style.setProperty(prop, v); else { n._g = 1; n.getBoundingClientRect(); requestAnimationFrame(() => n.style.setProperty(prop, v)); setTimeout(() => n.style.setProperty(prop, v), 60); } };

let timer;
export function toast(text, undo) {
  const t = $('toast'); t.replaceChildren(el(`<span>${esc(text)}</span>`), ...(undo ? [el('<button>Undo</button>')] : [el('<span></span>')]));
  if (undo) t.lastChild.onclick = () => { t.classList.remove('on'); undo(); };
  t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 6000);
}
export function form(title, body, okText, onOk, onDelete) { // onOk and onDelete return an error to show, or nothing
  const d = $('dlg');
  d.replaceChildren(el(`<form><h2>${esc(title)}</h2>${body}<p class="err" role="alert"></p><footer>${onDelete ? '<button type="button" data-d class="link-btn">Delete</button>' : ''}<button type="button" data-c>Cancel</button><button class="primary">${esc(okText)}</button></footer></form>`));
  const f = d.firstChild, main = f.querySelector('.primary');
  const run = async work => { main.disabled = true; f.querySelector('.err').textContent = ''; try { const bad = await work(); if (bad) { f.querySelector('.err').textContent = bad; move(f, [{ transform: 'none' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], 260); } else d.close(); } catch (e) { f.querySelector('.err').textContent = e.message; } main.disabled = false; };
  f.onsubmit = e => { e.preventDefault(); run(() => onOk(f.elements)); };
  f.querySelector('[data-c]').onclick = () => d.close(); if (onDelete) f.querySelector('[data-d]').onclick = () => run(onDelete);
  d.onclick = e => { if (e.target === d) d.close(); }; d.showModal();
  return f;
}
// A small box with the exact numbers, shown while the pointer is on a bar or the keyboard has reached it. fill(node) gives { value, label, more } or null, and high (0 to 1) when the bar fills only the lower part of its node.
export function hints(box, selector, fill) {
  const tip = el('<div class="tip" aria-hidden="true" hidden><b></b><span></span><div></div></div>'); box.append(tip); let on = null;
  const hide = () => { on?.classList.remove('hot'); on = null; tip.hidden = true; };
  const show = (n, x) => {
    const t = fill(n); if (!t) return hide(); if (on !== n) { on?.classList.remove('hot'); on = n; n.classList.add('hot'); }
    tip.children[0].textContent = t.value; tip.children[1].textContent = t.label; tip.children[2].replaceChildren(...(t.more || []).map(m => Object.assign(document.createElement('p'), { textContent: m }))); tip.hidden = false;
    const r = n.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, top = r.top + r.height * (1 - (t.high ?? 1)) - h - 8; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, (x ?? r.left + r.width / 2) - w / 2)) + 'px'; tip.style.top = (top < 8 ? r.bottom + 8 : top) + 'px';
  };
  box.addEventListener('pointermove', e => { const n = e.target.closest?.(selector); if (n && box.contains(n)) show(n, e.clientX); else if (on) hide(); });
  box.addEventListener('pointerleave', hide); addEventListener('scroll', hide, { passive: true, capture: true }); box.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  box.addEventListener('focusin', e => { const n = e.target.closest?.(selector); if (n?.matches(':focus-visible')) show(n); }); box.addEventListener('focusout', hide); return hide;
}
