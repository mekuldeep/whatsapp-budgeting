// Dates in budgets are Indian dates, wherever the server runs.
process.env.TZ = 'Asia/Kolkata';
try { process.loadEnvFile?.('.env'); } catch { /* no .env file: use the real environment */ }

const production = process.env.NODE_ENV === 'production';
export const config = {
  production,
  port: +process.env.PORT || 8123,
  databaseUrl: process.env.DATABASE_URL || '',
  dataDir: process.env.DATA_DIR || './data',
  brevoKey: process.env.BREVO_API_KEY || '',
  brevoSender: process.env.BREVO_SENDER_EMAIL || '',
  gmailUser: process.env.GMAIL_USER || '',
  gmailPassword: process.env.GMAIL_APP_PASSWORD || '',
  resendKey: process.env.RESEND_API_KEY || '',
  mailFrom: process.env.MAIL_FROM || '',
  aiDailyLimit: +process.env.AI_DAILY_LIMIT || 50,
  claudeKey: process.env.ANTHROPIC_API_KEY || '',
  claudeModel: process.env.CLAUDE_MODEL || 'claude-haiku-5-5',
  sarvamKey: process.env.SARVAM_API_KEY || '',
  geminiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
};
if (production && !config.databaseUrl) throw new Error('Set DATABASE_URL in production.');
if (production && !config.brevoKey && !(config.gmailUser && config.gmailPassword) && !(config.resendKey && config.mailFrom)) throw new Error('Set BREVO_API_KEY, or GMAIL_USER and GMAIL_APP_PASSWORD, or RESEND_API_KEY and MAIL_FROM, in production, so that people can sign in.');
