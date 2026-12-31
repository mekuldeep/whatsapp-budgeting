// Dates in budgets are Indian dates, wherever the server runs.
process.env.TZ = 'Asia/Kolkata';
try { process.loadEnvFile?.('.env'); } catch { /* no .env file: use the real environment */ }

const production = process.env.NODE_ENV === 'production';
export const config = {
  production,
  port: +process.env.PORT || 8123,
  databaseUrl: process.env.DATABASE_URL || '',
  dataDir: process.env.DATA_DIR || './data',
  otp: process.env.TEST_OTP || '123456', // for testing only, see src/signin.js
  aiDailyLimit: +process.env.AI_DAILY_LIMIT || 50,
  claudeKey: process.env.ANTHROPIC_API_KEY || '',
  claudeModel: process.env.CLAUDE_MODEL || 'claude-haiku-5-5',
  sarvamKey: process.env.SARVAM_API_KEY || '',
  geminiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
};
if (production && !config.databaseUrl) throw new Error('Set DATABASE_URL in production.');
