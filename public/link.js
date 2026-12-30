// The page behind the private link. The secret sits after "#", so it is never sent in an address or kept in server logs.
import { mountDashboard } from './dashboard.js';
import { $, esc } from './ui.js';
let token = decodeURIComponent(location.hash.slice(1));
try { if (token) sessionStorage.setItem('link', token); else token = sessionStorage.getItem('link') || ''; } catch { /* storage is off: the link works until a refresh */ }
history.replaceState(null, '', location.pathname);
let open = false, expires = 0;
function closed(m) { open = false; if ($('dlg').open) $('dlg').close(); $('left').textContent = ''; $('toast').classList.remove('on'); $('dash').innerHTML = `<div class="wait"><h1>This link has expired</h1><p class="sub" style="margin-top:10px">${esc(m || 'Type "dashboard" in the chat to get a new one.')}</p></div>`; }
async function api(body) {
  let r; try { r = await fetch('./api/dashboard', { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); } catch { throw new Error('No connection. Check your internet and try again.'); }
  const j = await r.json().catch(() => ({})); if (r.status === 401) closed(j.error); if (!r.ok) throw new Error(j.error || 'That did not work. Try again.'); return j;
}
// The link's secret goes in a header, never in an address, so the file is fetched here and then saved.
async function pdf(q) {
  let r; try { r = await fetch('./api/dashboard/report?' + new URLSearchParams(q), { headers: { authorization: 'Bearer ' + token } }); } catch { throw new Error('No connection. Check your internet and try again.'); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); if (r.status === 401) closed(j.error); throw new Error(j.error || 'The PDF could not be made. Try again.'); }
  const url = URL.createObjectURL(await r.blob()), a = Object.assign(document.createElement('a'), { href: url, download: decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition'))?.[1] || 'Hisaab.pdf') });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const tick = () => { if (!open) return; const s = Math.ceil((expires - Date.now()) / 1000); if (s <= 0) return closed(); $('left').textContent = s > 60 ? `Private link, open for ${Math.ceil(s / 60)} more minutes` : `Private link, closes in ${s} seconds`; };
if (!token) closed(); else api().then(s => { $('dash').replaceChildren(); const draw = mountDashboard($('dash'), (op, data) => api({ op, data }), pdf); open = true; expires = Date.parse(s.expires); draw(s); tick(); setInterval(tick, 1000); }).catch(e => { if (!$('dash').querySelector('h1')) $('dash').innerHTML = `<p class="wait">${esc(e.message)}</p>`; });
