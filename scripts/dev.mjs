// npm run dev: starts the app and restarts it when a file changes. "node --watch" misses files that an editor or a sync tool replaces,
// and can restart halfway through a save, so this compares file times and waits until the saving has stopped.
import { spawn } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';

const look = () => ['.env', ...readdirSync('src', { recursive: true }).map(f => 'src/' + f)].map(f => { try { const s = statSync(f); return s.isFile() ? `${f} ${s.mtimeMs} ${s.ino} ${s.size}` : ''; } catch { return ''; } }).sort().join('\n');
let child, running = look(), before = running, restarting = false;
const start = () => { child = spawn(process.execPath, ['src/start.js'], { stdio: 'inherit' }); child.on('exit', () => { child = null; if (restarting) { restarting = false; start(); } else console.log('The app stopped. It starts again when a file changes.'); }); };
start();
setInterval(() => {
  const now = look(), quiet = now === before; before = now; if (!quiet || now === running || restarting) return;
  running = now; console.log('\nFiles changed. Restarting…'); if (!child) return start(); restarting = true; child.kill('SIGTERM'); const old = child; setTimeout(() => old.exitCode === null && old.signalCode === null && old.kill('SIGKILL'), 4000).unref();
}, 700);
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { restarting = false; if (!child) process.exit(0); child.removeAllListeners('exit'); child.on('exit', () => process.exit(0)); child.kill('SIGTERM'); });
