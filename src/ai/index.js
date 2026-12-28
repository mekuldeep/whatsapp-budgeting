// The one place that chooses an AI. A provider has three functions that return a checked intent:
// text(state, text, now), bill(state, mime, base64, now) and voice(state, mime, base64, now), where voice also returns "heard".
import { gemini } from './gemini.js';
export const createAI = config => (config.geminiKey ? gemini(config) : null);
