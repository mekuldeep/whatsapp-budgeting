// The fonts for reports, read from disk on Node. Cloudflare bundles them instead (see src/cloudflare/worker.js).
import { readFile } from 'node:fs/promises';
let kept; const file = n => readFile(new URL(`./fonts/Mukta-${n}.ttf`, import.meta.url));
export const fonts = () => (kept ??= Promise.all([file('Regular'), file('Bold')]).then(([regular, bold]) => ({ regular, bold })));
