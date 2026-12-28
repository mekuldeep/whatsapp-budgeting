# Hisaab: WhatsApp expense and budget assistant

Track spending and manage budgets by sending a message in English, Hindi or Hinglish. "Hisaab" is a placeholder name.

This is the MVP: a web chat that works like the planned WhatsApp bot, with a server and a database. It is not connected to WhatsApp yet.

## What it does

- Adds expenses from text, a voice note or a bill photo
- Gives summaries for today, this week, last week, this month or last month
- Creates budgets and savings goals, and asks for the amount if it is missing
- Shows a month-end summary with a **Transfer budget** button
- Undoes and corrects entries
- Opens a dashboard from a private link that expires after 15 minutes

Transfer budget changes budget amounts only. No real money moves.

## Run it

You need Node.js 22 or later.

```
npm install
npm start
```

Open http://localhost:8123. Without any settings, data is kept in `./data` on your computer, and text messages, budgets and the dashboard all work.

**To turn on voice notes and bill photos,** copy `.env.example` to `.env`, add your Gemini key, and start again. On Gemini's free tier, use test data only, because Google can use that data to improve its products.

## Test it

```
npm test          # message, database, API and AI tests
npm run test:ui   # screens in Chrome; needs Playwright for Python
```

## Put it online

Any host that runs Node.js works, with any Postgres database. Set these on the host, never in the code:

| Setting | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Your Postgres address |
| `APP_ACCESS_CODE` | A code of 8 or more characters that testers type to start |
| `GEMINI_API_KEY` | Your Gemini key |

Run `npm run migrate` once to create the tables, then `npm start`. The host must serve the site over HTTPS, which sign-in and the microphone need.

GitHub Pages cannot run this version, because it has no server.

See [docs/architecture.md](docs/architecture.md) for how the parts fit together.
