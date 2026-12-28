const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = t => esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
let msgs = [], me = null, queue = Promise.resolve();

async function api(method, path, body) {
  let r;
  try { r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) }); }
  catch { throw new Error('No connection. Please check your internet and try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Please try again.'), { status: r.status });
  return j;
}

/* messages */
function draw() {
  $('log').innerHTML = msgs.map((m, i) => {
    const off = msgs.slice(i + 1).some(x => x.me) ? 'disabled' : '';
    const pick = (b, extra = '') => `<button data-a="${esc(b.id)}" data-t="${esc(b.title)}" ${off}>${esc(b.title)}${extra}</button>`;
    let h = `<div class="m ${m.me ? 'me' : ''} ${m.heard ? 'heard' : ''}">${m.img ? `<img src="${esc(m.img)}" alt="Bill photo you sent">` : ''}${m.note ? `<small>${esc(m.note)}</small>` : ''}${fmt(m.text || '')}</div>`;
    if (m.buttons) h += `<div class="acts">${m.buttons.map(b => pick(b)).join('')}</div>`;
    if (m.list) h += `<div class="rows">${m.list.map(b => pick(b, `<small>${esc(b.desc || '')}</small>`)).join('')}</div>`;
    if (m.link?.token) h += `<div class="acts"><a class="main" target="_blank" rel="noopener" href="/dashboard#${encodeURIComponent(m.link.token)}">${esc(m.link.title)}</a></div>`;
    if (m.link?.old) h += '<div class="acts"><button data-x="dashboard">Get a new link</button></div>';
    return h;
  }).join('');
  $('log').scrollTop = $('log').scrollHeight;
}
const push = (...m) => { msgs.push(...m); draw(); };
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join('');
function send(mine, message) {
  const id = newId(); push({ me: 1, ...mine });
  queue = queue.then(async () => {
    const wait = { text: message.type === 'image' ? 'Reading your bill…' : message.type === 'audio' ? 'Listening to your voice note…' : '…' }, t = setTimeout(() => push(wait), message.type === 'text' || message.type === 'action' ? 500 : 0);
    const go = () => api('POST', '/api/message', { id, ...message });
    let out;
    try { out = (await go().catch(e => { if (e.status) throw e; return new Promise(r => setTimeout(r, 1500)).then(go); })).replies; } // the same id makes a retry safe
    catch (e) { if (e.status === 401) return location.reload(); out = [{ text: e.message }]; }
    clearTimeout(t); msgs = msgs.filter(m => m !== wait); push(...out);
  });
}
const sendText = t => send({ text: t }, { type: 'text', text: t });

/* bill photos: made smaller here, sent once, not stored */
async function sendBill(file) {
  const u = URL.createObjectURL(file), im = new Image(); im.src = u;
  try { await im.decode(); } catch { return push({ text: 'I could not open that picture. Please send a JPG or PNG photo.' }); } finally { setTimeout(() => URL.revokeObjectURL(u), 1000); }
  const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', .85);
  send({ img: url, note: 'Bill photo' }, { type: 'image', mime: 'image/jpeg', data: url.split(',')[1] });
}

/* voice notes: recorded here and turned into a small WAV file that every AI provider accepts */
let rec = null; const MAX_SECONDS = 60;
async function startVoice() {
  if (rec) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return push({ text: 'This browser cannot record voice. Please type your message.' });
  rec = { starting: true };
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { rec = null; return push({ text: 'The microphone is not allowed. Allow it in your browser, or type your message.' }); }
  const r = new MediaRecorder(stream), parts = [], from = Date.now(); r.ondataavailable = e => parts.push(e.data);
  const tick = () => { const s = Math.floor((Date.now() - from) / 1000); $('heard').textContent = `Recording ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (s >= MAX_SECONDS) endVoice(true); };
  rec = { r, parts, stream, timer: setInterval(tick, 250) }; tick(); $('rec').hidden = false; r.start();
}
async function endVoice(ok) {
  const x = rec; if (!x?.r || x.ending) return; x.ending = true; clearInterval(x.timer); $('rec').hidden = true;
  await new Promise(done => { x.r.onstop = done; x.r.stop(); }); x.stream.getTracks().forEach(t => t.stop()); rec = null;
  if (!ok) return;
  try { const data = await toWav(new Blob(x.parts)); send({ note: 'Voice note' }, { type: 'audio', mime: 'audio/wav', data }); } catch { push({ text: 'That recording did not work. Please try again.' }); }
}
async function toWav(blob) {
  const ctx = new AudioContext(), a = await ctx.decodeAudioData(await blob.arrayBuffer()); ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(a.duration * 16000), 16000), src = off.createBufferSource(); src.buffer = a; src.connect(off.destination); src.start();
  const s = (await off.startRendering()).getChannelData(0), b = new DataView(new ArrayBuffer(44 + s.length * 2)), w = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); b.setUint32(4, 36 + s.length * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 16000, true); b.setUint32(28, 32000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, s.length * 2, true);
  s.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = no; f.readAsDataURL(new Blob([b])); });
}

/* controls */
$('send').onsubmit = e => { e.preventDefault(); const t = $('text').value.trim(); if (t) { $('text').value = ''; sendText(t); } };
$('log').onclick = e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) send({ text: b.dataset.t }, { type: 'action', action: b.dataset.a, title: b.dataset.t }); };
$('photo').onclick = () => $('file').click();
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) sendBill(f); };
$('mic').onclick = startVoice; $('recok').onclick = () => endVoice(true); $('recx').onclick = () => endVoice(false);
const EX = [['Add spending', ['coffee 120', 'chai pe 50 rupaye kharch hue', 'चाय पर 20 रुपये', 'lunch 180, auto 90']], ['Budgets', ['Create a Food budget of ₹5,000', 'Create a new fund called Trip']], ['Ask', ['summary this week', 'is mahine kitna kharcha hua', 'how much is left in Food?']], ['Month end', ['month end summary', 'move 500 from Food to Trip']], ['Fix mistakes', ['undo', 'change to Food']], ['See everything', ['dashboard']]];
const ex = t => `<button data-x="${esc(t)}">${esc(t)}</button>`;
$('ex').innerHTML = EX.map(([k, v]) => `<div><dt>${k}</dt><dd>${v.map(ex).join('')}</dd></div>`).join('');
$('tries').innerHTML = ['help', 'summary this week', 'month end summary', 'dashboard'].map(ex).join('');
document.addEventListener('click', e => { const x = e.target.closest('[data-x]')?.dataset.x; if (x) sendText(x); });

$('join').onsubmit = async e => {
  e.preventDefault(); const err = $('join').querySelector('.err'); err.textContent = '';
  try { await api('POST', '/api/session', { phone: $('f-num').value, code: $('f-code').value }); await start(); $('text').focus(); } catch (x) { err.textContent = x.message; }
};
$('more').onclick = () => {
  $('dlg').innerHTML = `<form method="dialog"><h2>Test account</h2><p style="margin-bottom:12px">Number ${esc(me.phone)}. Leaving this account means you cannot open it again. Deleting also removes its messages, budgets and entries for good.</p><p class="err" role="alert"></p><footer><button>Cancel</button><button type="button" id="leave">Leave account</button><button type="button" id="wipe" class="main">Delete my data</button></footer></form>`;
  const go = p => async () => { try { await api('DELETE', p, {}); location.reload(); } catch (x) { $('dlg').querySelector('.err').textContent = x.message; } };
  $('leave').onclick = go('/api/session'); $('wipe').onclick = go('/api/me'); $('dlg').showModal();
};

async function start() {
  me = await api('GET', '/api/me'); const on = me.signedIn;
  document.body.classList.toggle('new', !on); $('join').hidden = on; $('ex').hidden = $('foot').hidden = $('more').hidden = !on; $('codeBox').hidden = !me.needsCode;
  if (!on) return;
  $('who').textContent = 'Test version · ' + me.phone; $('intro').textContent = 'Tap any example, or type your own message in the chat.';
  msgs = me.history.flatMap(h => [{ me: 1, text: h.body.text || h.body.title || '', note: { image: 'Bill photo', audio: 'Voice note' }[h.body.type] }, ...h.replies]); draw();
}
start().catch(e => { document.body.classList.add('new'); $('intro').textContent = e.message; });
