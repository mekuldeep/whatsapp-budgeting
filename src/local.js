// Only for your own computer: every email gets the same sign-in code and nothing is sent. src/start.js uses this when no email service is set and
// NODE_ENV is not production, and then the app answers only to this computer. The Cloudflare version never loads this file.
export const LOCAL_CODE = '123456';
export const localCodes = { start: async () => ({ test: LOCAL_CODE }), check: async (email, typed) => ({ state: typed === LOCAL_CODE ? 'ok' : 'wrong', left: 5 }), clear: async () => {} };
