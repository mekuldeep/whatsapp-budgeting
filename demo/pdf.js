// The PDF maker with its fonts in one file, for the practice page. Bundled with esbuild.
import regular from '../src/report/fonts/Mukta-Regular.ttf';
import bold from '../src/report/fonts/Mukta-Bold.ttf';
export { makePdf } from '../src/report/pdf.js';
export const fonts = { regular, bold };
