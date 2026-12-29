// Everything the chat needs from outside the page: the server and the microphone. demo/backend.js is the version with no server.
export const demo = false;
export const openLink = null; // private links open their own page
export async function api(method, path, body) {
  let r;
  try { r = await fetch('.' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) }); } catch { throw new Error('No connection. Check your internet and try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'That did not work. Try again.'), { status: r.status });
  return j;
}
// Whether the browser will ask, has allowed or has blocked the microphone. Null when the browser does not say.
export const micState = async () => { try { return await navigator.permissions.query({ name: 'microphone' }); } catch { return null; } };
// Starts a recording. onLevel gets loudness from 0 to 1. stop() resolves the message to send, as a small WAV that every AI provider accepts.
export async function voice({ onLevel }) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('This browser cannot record voice. Type your message instead.');
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) {
    if (['NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(e.name)) throw Object.assign(new Error('The microphone is blocked.'), { blocked: true });
    throw new Error(e.name === 'NotFoundError' ? 'No microphone was found on this device. Type your message instead.' : 'The microphone did not start. Close other apps that may be using it, then try again.');
  }
  const r = new MediaRecorder(stream), parts = [], ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 512; ctx.resume?.().catch(() => {}); ctx.createMediaStreamSource(stream).connect(an); const b = new Uint8Array(an.fftSize);
  const t = setInterval(() => { an.getByteTimeDomainData(b); let s = 0; for (const v of b) s += (v - 128) ** 2; onLevel(Math.min(1, Math.sqrt(s / b.length) / 34)); }, 90);
  r.ondataavailable = e => parts.push(e.data); r.start();
  const end = async () => { clearInterval(t); const done = new Promise(ok => (r.onstop = ok)); if (r.state !== 'inactive') { r.stop(); await done; } stream.getTracks().forEach(x => x.stop()); ctx.close(); };
  return { cancel: end, stop: async () => { await end(); try { return { type: 'audio', mime: 'audio/wav', data: await wav(new Blob(parts)) }; } catch { throw new Error('That recording did not work. Try again.'); } } };
}
async function wav(blob) {
  const ctx = new AudioContext(), a = await ctx.decodeAudioData(await blob.arrayBuffer()); ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(a.duration * 16000), 16000), src = off.createBufferSource(); src.buffer = a; src.connect(off.destination); src.start();
  const s = (await off.startRendering()).getChannelData(0), b = new DataView(new ArrayBuffer(44 + s.length * 2)), w = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); b.setUint32(4, 36 + s.length * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 16000, true); b.setUint32(28, 32000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, s.length * 2, true);
  s.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = no; f.readAsDataURL(new Blob([b])); });
}
