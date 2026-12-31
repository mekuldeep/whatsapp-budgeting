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

Reports: "send my December report", "UPI expenses PDF" or "last 3 months PDF" makes a PDF. The file is made when it is opened and is not stored.

Family: "add my brother 98xxxxxx10" sends an invite, and "split" or "8000 electricity bill send 4000 to bhai" shares an expense with them after they accept. Hisaab keeps track of who owes whom.

## Run it

You need Node.js 20, 22 or 24. The project suggests 22 in `.nvmrc`. With [nvm](https://github.com/nvm-sh/nvm), `nvm use` picks that version in the current terminal and leaves your other versions alone.

```
npm install
npm start
```

Open http://localhost:8123. Without any settings, data is kept in `./data` on your computer, and text messages, budgets and the dashboard all work.

**To turn on voice notes and bill photos,** copy `.env.example` to `.env`, add your keys, and start again.

| Job | Uses | Key |
| --- | --- | --- |
| Bill photos and unclear messages | Claude Haiku 5.5 | `ANTHROPIC_API_KEY` |
| Voice notes, up to 30 seconds | Sarvam | `SARVAM_API_KEY` |
| Any job above without its key | Gemini | `GEMINI_API_KEY` |

On Gemini's free tier, use test data only, because Google can use that data to improve its products.

To see what the AI reads from your own samples:

```
npm run check:ai -- bill.jpg voice.wav "bhai kal momos wale ko 80 diye the"
```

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
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` | Send the sign-in code with Brevo. No domain is needed: confirm one sender address in Brevo under Senders and set it here |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | When no Brevo key is set, send the sign-in code from a Gmail account. Use an app password (Google Account > Security > 2-Step Verification > App passwords), never the account's own password. Good for testing, about 500 emails a day |
| `RESEND_API_KEY`, `MAIL_FROM` | Send it with Resend instead, when neither of those is set. `MAIL_FROM` is the sender, on a domain verified there. Without any of these, your own computer uses the fixed code `123456` and sends nothing |
| `ANTHROPIC_API_KEY`, `SARVAM_API_KEY` | Your AI keys |

Run `npm run migrate` once to create the tables, then `npm start`. The host must serve the site over HTTPS, which sign-in and the microphone need.

GitHub Pages cannot run this version, because it has no server.

See [docs/architecture.md](docs/architecture.md) for how the parts fit together.

## Deploy to Cloudflare

Every push to `server-and-database` runs the tests and, if they pass, puts the app live (`.github/workflows/deploy.yml`). Saved data and secrets stay.

It needs one repository secret, `CLOUDFLARE_API_TOKEN`, made in Cloudflare with the "Edit Cloudflare Workers" template and limited to the account in `wrangler.jsonc`. Add it on GitHub under Settings > Secrets and variables > Actions.

The app's own secrets stay in Cloudflare, under the app's Settings > Variables and Secrets: `ANTHROPIC_API_KEY` (bills and unclear messages) and `SARVAM_API_KEY` (voice notes). Without the AI keys, Cloudflare's own AI does those jobs within its free daily allowance, and bill totals are always confirmed.

`bash deploy.sh` does the same from your own computer and asks for any missing secrets. `npm run test:cloudflare` tries the Cloudflare version locally.
