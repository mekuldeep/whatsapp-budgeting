import * as backend from './backend.js';
import { $, esc, el, move, grow, calm, toast, form } from './ui.js';

const { api } = backend, wait = ms => new Promise(r => setTimeout(r, ms));
let me = null, queue = Promise.resolve(), last = '', day = '', tail = null;
const fmt = t => esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>'), clock = d => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/* messages: each one is added once and never redrawn, so nothing jumps */
const toEnd = smooth => { const l = $('log'); l.scrollTo({ top: l.scrollHeight, behavior: smooth && !calm.matches ? 'smooth' : 'auto' }); };
// A new message pushes the whole chat up in one smooth movement, and your own rises out of the message box, as in WhatsApp.
let slide = null, leaving = null; // leaving: the typing dots, taken away in the same movement as the reply arrives
function add(n, live, from = 'bot') {
  const box = $('thread'), out = leaving; leaving = null;
  if (!live) { out?.remove(); box.append(n); return n; }
  const mark = [...box.children].findLast(x => x !== out), was = mark?.getBoundingClientRect().top; slide?.cancel(); slide = null;
  out?.remove(); box.append(n); toEnd(); if (calm.matches) return n;
  const up = Math.min(mark ? Math.max(0, was - mark.getBoundingClientRect().top) : n.offsetHeight, 420), ease = 'cubic-bezier(.22,1,.36,1)', me = from === 'me';
  slide = box.animate([{ transform: `translateY(${up}px)` }, { transform: 'none' }], { duration: me ? 420 : 340, easing: ease });
  if (me) { // from the text box to its own place on the right
    const a = $('send').querySelector('.box').getBoundingClientRect(), b = n.getBoundingClientRect(), x = Math.max(-260, Math.min(0, a.left + 14 - b.left));
    n.animate([{ transform: `translate(${x * .55}px, 26px) scale(.94)`, opacity: .35 }, { opacity: 1, offset: .35 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: ease });
  } else n.animate([{ transform: 'translateY(6px) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: ease });
  return n;
}
function bubble(html, who, at, live, extra = '') { // the first bubble of a turn gets the tail
  const d = new Date(at), k = d.toDateString(), today = new Date(); if (k !== day) { day = k; add(el(`<div class="day">${k === today.toDateString() ? 'Today' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</div>`)); last = ''; }
  if (last === who) tail?.classList.remove('tail'); // only the last bubble of a turn has one
  const n = add(el(`<div class="msg ${who} ${last === who ? '' : 'first'} tail ${extra}">${html}<span class="meta">${clock(at)}</span></div>`), live, who); last = who; tail = n; return n;
}
const icon = i => `<svg class="i"><use href="#i-${i}"/></svg>`;
function addReply(r, at, live) {
  const doc = r.file && `<a class="doc" target="_blank" rel="noopener" href="${esc('/api/report?' + new URLSearchParams(Object.entries(r.file.q).filter(x => x[1])))}"><b>PDF</b><span>${esc(r.file.name)}<small>Tap to open</small></span></a>`;
  const b = bubble(doc ? `${doc}<span class="cap">${fmt(r.text || '')}</span>` : fmt(r.text || ''), 'bot', at, live, doc ? 'file' : ''); if (doc && backend.openFile) b.querySelector('.doc').onclick = e => { e.preventDefault(); backend.openFile(r.file).then(bad => bad && toast(bad)); };
  if (r.join) { // the link can be copied from the message, or sent with WhatsApp
    const url = `${location.origin}/#join=${r.join.code}`, a = el(`<button type="button" class="copy">${esc(url)}<small>Tap to copy</small></button>`); a.onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { toast('Copy did not work. Press and hold the link instead.'); } };
    b.replaceChildren(...[...b.childNodes].flatMap(n => { const at = n.nodeType === 3 ? n.data.indexOf('{link}') : -1; return at < 0 ? [n] : [n.data.slice(0, at), a, n.data.slice(at + 6).replace(/^\n/, '')]; }));
    add(el(`<div class="opts"><a target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${r.join.text} ${url}`)}">${icon('out')}Share on WhatsApp</a></div>`), live);
  }
  if (r.buttons) add(el(`<div class="opts">${r.buttons.map(b => `<button data-a="${esc(b.id)}">${esc(b.title)}</button>`).join('')}</div>`), live);
  if (r.list) { const o = add(el(`<div class="opts"><button>${icon('list')}${esc(r.listTitle || 'Choose')}</button></div>`), live); o.dataset.ids = JSON.stringify(r.list.map(x => x.id)); o.firstChild.onclick = () => sheet(r, o); }
  if (r.link?.token) { const o = add(el(`<div class="opts"><a target="_blank" rel="noopener" href="./dashboard#${encodeURIComponent(r.link.token)}">${icon('out')}${esc(r.link.title)}</a></div>`), live); if (backend.openLink) o.firstChild.onclick = e => { e.preventDefault(); const bad = backend.openLink(r.link.token); if (bad) toast(bad); }; }
  if (r.link?.old) { const o = add(el(`<div class="opts"><button>${icon('out')}${esc(r.link.title)}</button></div>`), live); o.firstChild.onclick = () => toast('For your safety this link is not kept here. Type "dashboard" to get a new one.'); }
}
// One answer for each question: once a choice is sent, its buttons cannot be used again.
const lock = (o, b) => { o?.querySelectorAll('button').forEach(x => { x.disabled = true; x.classList.toggle('on', x === b); }); };
const unlock = o => o?.querySelectorAll('button').forEach(x => { x.disabled = false; x.classList.remove('on'); });
function sheet(r, o) { // a list opens from the bottom, as it does in WhatsApp
  const d = $('dlg'); d.className = 'sheet'; d.replaceChildren(el(`<div><h2>${esc(r.listTitle || 'Choose')}</h2><div class="in">${r.list.map(b => `<button data-id="${esc(b.id)}"><span>${esc(b.title)}<small>${esc(b.desc || '')}</small></span></button>`).join('')}</div></div>`));
  d.onclick = async e => { const b = e.target.closest('[data-id]'); if (e.target === d) d.close(); if (!b || d.dataset.busy) return; d.dataset.busy = 1; b.classList.add('on'); await wait(calm.matches ? 0 : 200); delete d.dataset.busy; d.close(); lock(o, o?.firstChild); send({ type: 'action', action: b.dataset.id, title: b.querySelector('span').firstChild.textContent }, {}, o); };
  d.showModal(); // the class stays after closing, because removing it early flashed an empty white box
}
const TICK = { wait: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><path d="M12 8.5V12l2.5 1.5"/></svg>', sent: '<svg class="i seen" viewBox="0 0 28 24"><path d="M2 13l5 5L18 7M12 16l2 2L25 7"/></svg>', bad: '<svg class="i" viewBox="0 0 24 24"><path d="M12 5v9M12 18v.5"/></svg>' };
function addMine(m, at, live) {
  const html = m.type === 'image' && m.img ? `<img src="${esc(m.img)}" alt="Bill photo you sent">` : m.type === 'image' ? 'Bill photo'
    : m.type === 'audio' ? `${icon('mic')}<span class="bars">${(m.levels || [.3, .6, .4, .9, .7, .5, .8, .4, .6, .3, .5, .2, .4, .7, .5, .3]).map(v => `<i style="height:${Math.round(5 + v * 24)}px"></i>`).join('')}</span>` : esc(m.text || m.title || '');
  const n = bubble(html, 'me', at, live, m.type === 'image' && m.img ? 'shot' : m.type === 'audio' ? 'vn' : ''), meta = n.querySelector('.meta'), t = el('<span></span>'); meta.append(t);
  const mark = k => { t.innerHTML = TICK[k]; }; mark(live ? 'wait' : 'sent'); return { n, mark };
}
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join('');
const presence = t => ($('presence').textContent = t);
function send(message, show = {}, from = null) {
  const id = newId(); $('thread').querySelector('.starters')?.remove();
  const mine = addMine({ ...message, ...show }, Date.now(), true);
  queue = queue.then(async () => {
    await wait(calm.matches ? 0 : 200); presence('typing…'); const typing = add(el(`<div class="msg bot ${last === 'bot' ? '' : 'first'} tail typing" aria-label="Hisaab is replying"><i></i><i></i><i></i></div>`), true), from = Date.now();
    const go = () => api('POST', '/api/message', { id, ...message }); let out = null, bad = null;
    try { out = (await go().catch(e => { if (e.status) throw e; return wait(1500).then(go); })).replies; } catch (e) { if (e.status === 401) return location.reload(); bad = e; } // the same id makes a retry safe
    if (!calm.matches) await wait(Math.max(0, 420 - (Date.now() - from)));
    leaving = typing; mine.mark(bad ? 'bad' : 'sent'); presence('Business account');
    if (bad) unlock(from);
    if (bad) return addReply({ text: bad.message }, Date.now(), true);
    for (const [i, r] of out.entries()) { if (i && !calm.matches) await wait(240); addReply(r, Date.now(), true); }
    if (leaving) { leaving.remove(); leaving = null; }
  }).catch(e => { console.error(e); presence('Business account'); addReply({ text: 'That did not work. Try again.' }, Date.now(), true); });
}
const sendText = t => send({ type: 'text', text: t });

/* bill photos: made smaller here and sent once */
async function sendBill(file) {
  const u = URL.createObjectURL(file), im = new Image(); im.src = u;
  try { await im.decode(); } catch { return toast('That picture did not open. Send a JPG or PNG photo.'); } finally { setTimeout(() => URL.revokeObjectURL(u), 1000); }
  const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', .85); send({ type: 'image', mime: 'image/jpeg', data: url.split(',')[1] }, { img: url });
}

/* camera on a computer: live view, then check the photo before sending */
async function camera() {
  const d = $('dlg'); d.className = ''; let stream = null, photo = null, url = '';
  d.replaceChildren(el('<div class="cam"><h2>Take a photo of your bill</h2><div class="view"><video autoplay playsinline muted></video><img alt="Photo to send" hidden><p>Starting the camera</p></div><footer><button type="button" data-c>Cancel</button><button type="button" data-u>Upload instead</button><button type="button" data-r hidden>Retake</button><button type="button" class="primary" data-s disabled>Take photo</button></footer></div>'));
  const q = s => d.querySelector(s), video = q('video'), img = q('img'), note = q('.view p'), main = q('[data-s]'), stop = () => stream?.getTracks().forEach(t => t.stop());
  const live = on => { video.hidden = !on; img.hidden = on; q('[data-r]').hidden = on; q('[data-u]').hidden = !on; main.textContent = on ? 'Take photo' : 'Send'; };
  d.addEventListener('close', () => { stop(); stream = 'closed'; if (url) URL.revokeObjectURL(url); }, { once: true });
  q('[data-c]').onclick = () => d.close(); q('[data-u]').onclick = () => { d.close(); $('file').click(); }; q('[data-r]').onclick = () => { photo = null; live(true); };
  main.onclick = async () => {
    if (photo) { const p = photo; d.close(); return sendBill(p); }
    const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; c.getContext('2d').drawImage(video, 0, 0);
    photo = await new Promise(r => c.toBlob(r, 'image/jpeg', .92)); if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(photo); img.src = url; live(false); move(img, [{ opacity: .2 }, { opacity: 1 }], 260);
  };
  d.showModal();
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error();
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (stream === 'closed') return s.getTracks().forEach(t => t.stop());
    stream = s; video.srcObject = s; await video.play(); note.hidden = true; main.disabled = false;
  } catch { if (stream !== 'closed') note.textContent = 'The camera is not available here. Allow it in your browser, or upload an image instead.'; }
}
/* menus */
function menu(button, box) {
  const set = on => { if (on !== box.hidden) return; box.hidden = !on; button.setAttribute('aria-expanded', on); if (on) { move(box, [{ opacity: 0, transform: 'translateY(8px) scale(.96)' }, { opacity: 1, transform: 'none' }], 200); box.querySelector('button').focus(); } };
  button.onclick = () => set(box.hidden); document.addEventListener('pointerdown', e => { if (!box.contains(e.target) && !button.contains(e.target)) set(false); }); box.addEventListener('click', () => set(false));
  box.onkeydown = e => { const l = [...box.querySelectorAll('button')], i = l.indexOf(document.activeElement); if (e.key === 'Escape') { set(false); button.focus(); } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length].focus(); } };
}
menu($('photo'), $('attach'));
$('upload').onclick = () => $('file').click();
$('takePhoto').onclick = $('cam').onclick = () => { if (matchMedia('(pointer:coarse)').matches) $('shot').click(); else camera(); }; // phones open their own camera app
$('file').onchange = $('shot').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) sendBill(f); };
$('text').addEventListener('paste', e => { const f = [...e.clipboardData.files].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); sendBill(f); } });

$('chat').ondragover = e => e.preventDefault(); $('chat').ondrop = e => { e.preventDefault(); const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/')); if (f) sendBill(f); };

/* voice notes */
let rec = null; const MAX = 29; // Sarvam accepts up to 30 seconds
const recording = on => { $('rec').hidden = !on; $('send').hidden = on; };
// The browser shows its own Allow question only once, so we explain first. If it was blocked before, only the user can turn it back on.
let micOk = false;
function micSheet(html) {
  const d = $('dlg'); d.className = 'sheet mic'; d.replaceChildren(el(`<div><span class="ring">${icon('mic')}</span>${html}<footer><button type="button" class="primary" data-go></button><button type="button" data-no></button></footer></div>`));
  d.onclick = e => { if (e.target === d || e.target.closest('[data-no]')) d.close(); }; return d;
}
async function askMic() {
  if (rec) return; const s = await backend.micState?.();
  if (!backend.micState || micOk || s?.state === 'granted') return startVoice(); if (s?.state === 'denied') return micHelp();
  const d = micSheet('<h2>Enable microphone</h2><p>Hisaab uses it only while you record a voice note. When your browser asks, choose <b>Allow</b>.</p>'), go = d.querySelector('[data-go]');
  go.textContent = 'Enable microphone'; d.querySelector('[data-no]').textContent = 'Not now'; go.onclick = () => { d.close(); startVoice(); }; d.showModal();
}
function micSteps() {
  const u = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1), app = /CriOS/.test(u) ? 'Chrome' : /EdgiOS/.test(u) ? 'Edge' : /FxiOS/.test(u) ? 'Firefox' : '';
  if (ios && app) return ['Open the <b>Settings</b> app on your phone', `Find <b>${app}</b> in the list of apps`, 'Turn on <b>Microphone</b>', 'Come back here and tap Try again'];
  if (ios) return ['Tap the page menu button in the address bar', 'Open the <b>website settings</b>', 'Set <b>Microphone</b> to <b>Allow</b>', 'Come back here and tap Try again'];
  if (/Android/.test(u)) return ['Tap the icon to the left of the web address', 'Tap <b>Permissions</b>, then <b>Microphone</b>', 'Choose <b>Allow</b>', 'Come back here and tap Try again'];
  if (/Safari/.test(u) && !/Chrome|Chromium/.test(u)) return ['Open the <b>Safari</b> menu at the top of the screen', 'Choose <b>Settings for this website</b>', 'Set <b>Microphone</b> to <b>Allow</b>', 'Come back here and click Try again'];
  return ['Click the icon to the left of the web address', 'Turn on <b>Microphone</b>, or set it to <b>Allow</b>', 'Come back here and click Try again'];
}
async function micHelp() {
  micOk = false; const d = micSheet(`<h2>Microphone is blocked</h2><p>It was blocked before, so your browser will not ask again. To turn it on:</p><ol>${micSteps().map(x => `<li>${x}</li>`).join('')}</ol>`), go = d.querySelector('[data-go]');
  go.textContent = 'Try again'; d.querySelector('[data-no]').textContent = 'I will type instead'; go.onclick = () => { d.close(); startVoice(); }; if (!d.open) d.showModal();
  const s = await backend.micState?.(); if (s) s.onchange = () => { if (s.state === 'granted' && d.open && d.classList.contains('mic')) { d.close(); toast('Microphone is on. Tap it to record.'); } };
}
async function startVoice() {
  if (rec) return; rec = {}; const levels = [], w = $('wave'); w.replaceChildren();
  const onLevel = v => { levels.push(v); const i = el('<i></i>'); w.append(i); i.getBoundingClientRect(); i.style.setProperty('--h', Math.max(.08, v)); if (w.children.length > 90) w.firstChild.remove(); };
  const mine = rec;
  try { const v = await backend.voice({ onLevel, onText: t => { mine.text = t; $('heard').textContent = t; } }); Object.assign(mine, v, { levels, from: Date.now() }); } catch (e) { rec = null; return e.blocked ? micHelp() : toast(e.message); }
  micOk = true; const tick = () => { const s = Math.floor((Date.now() - mine.from) / 1000); if (!mine.text) $('heard').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (s >= MAX) endVoice(true); };
  mine.timer = setInterval(tick, 250); tick(); recording(true);
}
async function endVoice(ok) {
  const r = rec; if (!r?.stop || r.ending) return; r.ending = true; clearInterval(r.timer); recording(false);
  try { if (!ok) await r.cancel(); else { const m = await r.stop(), n = 26, l = r.levels; if (m) send(m, { levels: l.length >= 6 ? Array.from({ length: n }, (_, i) => l[Math.floor(i * l.length / n)]) : undefined }); else toast('I did not hear anything. Try again.'); } } catch (e) { toast(e.message); } rec = null;
}
$('mic').onclick = askMic; $('recok').onclick = () => endVoice(true); $('recx').onclick = () => endVoice(false);

/* typing and taps */
$('text').oninput = () => { const on = !!$('text').value.trim(); if ($('go').hidden === !on) return; $('go').hidden = !on; $('mic').hidden = $('cam').hidden = on; move($(on ? 'go' : 'mic').firstElementChild, [{ transform: 'scale(.4)' }, { transform: 'none' }], 180); };
$('send').onsubmit = e => { e.preventDefault(); const t = $('text').value.trim(); if (!t) return; $('text').value = ''; $('text').oninput(); if (/^(sign|log) ?(out|off)$/i.test(t)) return askOut(); sendText(t); };
document.addEventListener('click', e => {
  const x = e.target.closest('[data-x]'), a = e.target.closest('[data-a]');
  if (x) x.dataset.x === '#bill' ? sampleBill() : sendText(x.dataset.x);
  if (a && !a.disabled) { const o = a.closest('.opts'); lock(o, a); send({ type: 'action', action: a.dataset.a, title: a.textContent }, {}, o); }
});
if (backend.demo) $('attach').append(el('<button type="button" role="menuitem" data-x="#bill"><svg class="i"><use href="#i-list"/></svg>Use a sample bill</button>'));
const STARTERS = ['coffee 120', 'Create a Food budget of ₹5,000', 'Split a bill', 'help']; // WhatsApp also shows up to four of these in a new chat
function sampleBill() {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 520; c.height = 640; g.fillStyle = '#fdfdfb'; g.fillRect(0, 0, 520, 640); g.fillStyle = '#222';
  const t = (s, x, y, f = 22, a = 'left') => { g.font = `${f}px monospace`; g.textAlign = a; g.fillText(s, x, y); };
  t('CAFE GULMOHAR', 260, 60, 32, 'center'); t('Sample bill for testing', 260, 92, 18, 'center'); t('Date: ' + new Date().toLocaleDateString('en-GB'), 40, 150); t('Bill no: 1042', 40, 182);
  [['Masala dosa x2', '240.00'], ['Filter coffee x2', '120.00'], ['Vada plate', '90.00']].forEach(([a, b], i) => { t(a, 40, 250 + i * 40); t(b, 480, 250 + i * 40, 22, 'right'); });
  g.fillRect(40, 372, 440, 2); [['Subtotal', '450.00'], ['CGST 2.5%', '11.25'], ['SGST 2.5%', '11.25']].forEach(([a, b], i) => { t(a, 40, 410 + i * 36); t(b, 480, 410 + i * 36, 22, 'right'); }); t('TOTAL', 40, 540, 30); t('Rs 472.50', 480, 540, 30, 'right'); t('Paid by UPI', 260, 600, 20, 'center');
  c.toBlob(sendBill);
}

/* account */
// Signing in asks for the email. Creating an account also asks for a name and mobile number. Then both ask for the OTP.
// An invite link ends with "#join=" and a code. The code is kept until this person is signed in.
let invite = /^#join=([0-9a-f]{16})$/.exec(location.hash)?.[1] || ''; try { if (invite) localStorage.setItem('join', invite); else invite = localStorage.getItem('join') || ''; } catch { /* storage is off: it works until a refresh */ }
if (location.hash) history.replaceState(null, '', location.pathname);
let ask = false, making = false, soon = null, test = '';
function countdown(b) { // a new code can be asked for after 45 seconds
  clearInterval(soon); let left = 45; const tick = () => { b.disabled = left > 0; b.textContent = left > 0 ? `Send a new code in ${left}s` : 'Send a new code'; if (left-- <= 0) clearInterval(soon); }; tick(); soon = setInterval(tick, 1000);
}
const mine = () => ({ email: $('f-mail').value, ...(making && { name: $('f-name1').value, phone: $('f-num').value }) });
function step(otp, create = making) {
  ask = otp; making = create; $('step1').hidden = $('join-or').hidden = $('join-switch').hidden = otp; $('step2').hidden = $('join-back').hidden = $('join-again').hidden = !otp; $('f-otp').value = ''; $('joinForm').querySelector('.err').textContent = '';
  for (const l of $('step1').querySelectorAll('[data-new]')) { l.hidden = !making; l.querySelector('input').disabled = !making; } // a disabled field is not required
  $('join-title').textContent = otp ? 'Check your email' : making ? 'Create account' : 'Sign in'; $('join-go').textContent = otp ? (making ? 'Create account' : 'Sign in') : 'Continue'; $('join-back').textContent = making ? 'Change my details' : 'Change email';
  $('join-sub').textContent = otp ? (backend.demo ? 'This is a practice page, so no email is sent. The OTP is 123456.' : test ? `This is your local copy, so no email is sent. The OTP is ${test}.` : `We sent a 6-digit code to ${$('f-mail').value.trim()}. If you don't see it, look in Spam.`) : making ? (invite ? 'You are invited to split a bill on Hisaab. Create your account to see it.' : 'Keep your hisaab by chatting. We will email you a code.') : 'Enter your email and we will send you a code.';
  $('join-or').textContent = making ? 'Already have an account?' : 'New to Hisaab?'; $('join-switch').textContent = making ? 'Sign in' : 'Create account'; (otp ? $('f-otp') : making ? $('f-name1') : $('f-mail')).focus(); if (otp) countdown($('join-again'));
}
$('join-switch').onclick = () => step(false, !making);
$('join-back').onclick = () => step(false);
$('join-again').onclick = async () => { const err = $('joinForm').querySelector('.err'); err.textContent = ''; $('join-again').disabled = true; try { await api('POST', '/api/session', mine()); step(true); toast('A new code was sent.'); } catch (x) { err.textContent = x.message; $('join-again').disabled = false; } };
$('joinForm').onsubmit = async e => {
  e.preventDefault(); const err = $('joinForm').querySelector('.err'), go = $('join-go'), name = go.textContent; if (go.disabled) return; err.textContent = '';
  const otp = $('f-otp').value.replace(/\s/g, ''); if (ask && !/^\d{6}$/.test(otp)) return void (err.textContent = 'Type the 6-digit OTP.');
  go.disabled = true; go.textContent = 'Please wait…';
  try { const r = await api('POST', '/api/session', { ...mine(), ...(ask && { otp }) }); go.textContent = name; test = r.test || ''; if (r.next) step(true); else { await start(); step(false, false); if (!$('chat').hidden) $('text').focus(); } }
  catch (x) { go.textContent = name; err.textContent = x.message; if (ask) { $('f-otp').value = ''; $('f-otp').focus(); } } finally { go.disabled = false; }
};
// Accounts made before emails were asked: adding one lets the person open this same chat again.
function emailForm() {
  let sent = ''; const f = form('Add your email to keep this chat', `<p class="sub" style="margin-bottom:14px">Hisaab now signs you in with your email. Add it here, and you can open this same chat on any phone or computer.</p><label>Email<input id="f-mail2" name="email" type="email" autocomplete="email" maxlength="120" required></label><label data-code hidden>OTP from the email<input id="f-otp2" class="pin" name="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label>`, 'Send code', async x => {
    const email = x.email.value.trim(), otp = x.otp.value.replace(/\s/g, '');
    if (sent !== email) { await api('POST', '/api/email', { email }); sent = email; f.querySelector('[data-code]').hidden = false; f.querySelector('.primary').textContent = 'Save email'; x.otp.focus(); return `We sent a code to ${email}.`; }
    if (!/^\d{6}$/.test(otp)) return 'Type the 6-digit OTP.'; await api('POST', '/api/email', { email, otp }); toast('Email saved. Use it to open this chat again.');
  }); $('dlg').className = '';
}
async function signOut() { await api('DELETE', '/api/session', {}); location.reload(); }
function askOut() {
  const lost = me?.email === false && !backend.demo; // an older account with no email cannot be opened again, so say that clearly, but never keep anyone in
  form('Log out?', `<p class="sub">${backend.demo ? 'This practice chat will be cleared.' : lost ? '<b>This chat has no email saved, so you cannot open it again after you log out.</b> To keep it, tap Cancel and add an email that is not used by another Hisaab account.' : 'Your chat and expenses stay saved. Sign in with the same email to see them again.'}</p>`, lost ? 'Log out anyway' : 'Log out', signOut); $('dlg').className = '';
}
$('logout').onclick = askOut;
$('useSample').onclick = async () => { await api('POST', '/api/session', { sample: true }); await start(); };
// Phones slide the keyboard over the page, so the chat shrinks to the part that is still visible.
const view = window.visualViewport;
function fit() {
  if (!view || view.scale > 1.01) return; const c = $('chat'), open = innerHeight - view.height > 80 || view.offsetTop > 0;
  c.style.height = open ? view.height + 'px' : ''; c.style.top = open ? view.offsetTop + 'px' : ''; if (open) toEnd();
}
view?.addEventListener('resize', fit); view?.addEventListener('scroll', fit);
// Messages from family members. WhatsApp delivers these by itself; here the page asks for them while it is open.
let seen = 0, timer = null, active = Date.now();
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { const idle = Date.now() - active > 120000; active = Date.now(); if (idle) look(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { active = Date.now(); look(); } });
function watch() { clearTimeout(timer); if (!backend.demo) timer = setTimeout(look, Date.now() - active > 120000 ? 30000 : 5000); }
async function look() {
  clearTimeout(timer); if (document.hidden || $('chat').hidden || backend.demo) return watch();
  try {
    const { notes } = await api('GET', '/api/updates?after=' + seen);
    for (const n of notes) { if (n.seq <= seen) continue; seen = n.seq; queue = queue.then(async () => { last = last === 'bot' ? '' : last; for (const r of n.replies) { addReply(r, n.at, true); await wait(calm.matches ? 0 : 240); } }); }
  } catch (e) { if (e.status === 401) return; }
  watch();
}
async function start() {
  me = await api('GET', '/api/me'); document.body.classList.remove('loading'); const on = me.signedIn; $('join').hidden = on; $('chat').hidden = !on; $('useSample').hidden = !backend.demo;
  if (!on) return;
  if (invite) { try { await api('POST', '/api/invite', { code: invite }); me = await api('GET', '/api/me'); } catch (e) { toast(e.message); } invite = ''; try { localStorage.removeItem('join'); } catch { /* nothing was kept */ } }
  last = day = ''; $('thread').replaceChildren();
  for (const h of me.history) {
    if (h.body.type === 'action') { const id = h.body.action, o = [...$('thread').querySelectorAll('.opts')].findLast(x => x.querySelector(`[data-a="${CSS.escape(id)}"]`) || (x.dataset.ids && JSON.parse(x.dataset.ids).includes(id))); if (o) lock(o, o.querySelector(`[data-a="${CSS.escape(id)}"]`) || o.firstChild); }
    if (h.body.type !== 'note') addMine(h.body, h.at); h.replies.forEach(r => addReply(r, h.at)); }
  seen = Math.max(0, ...me.history.map(h => h.seq || 0)); watch();
  if (me.email === false && !backend.demo) emailForm();
  if (!me.history.length) $('thread').append(el(`<div class="opts starters">${STARTERS.map(t => `<button data-x="${esc(t)}">${esc(t)}</button>`).join('')}</div>`));
  toEnd(); requestAnimationFrame(() => toEnd());
}
step(false, !!invite); start().catch(e => { document.body.classList.remove('loading'); $('join').hidden = false; $('joinForm').querySelector('.err').textContent = e.message; });
