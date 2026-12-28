# Hisaab: WhatsApp expense and budget assistant (MVP)

Track spending and manage budgets by sending a message in English, Hindi or Hinglish. "Hisaab" is a placeholder name.

This is the practice version: a web chat that works like the planned WhatsApp bot. It is not connected to WhatsApp yet.

## What works

- Add expenses by text: `coffee 120`, `chai pe 50 rupaye kharch hue`, `चाय पर 20 रुपये`
- Ask for a summary: today, this week, last week, this month or last month
- Create budgets: `Create a Coffee budget of ₹1,000` (it asks if the amount is missing)
- Month-end summary and Transfer budget, by button or message
- Undo and correct entries
- Dashboard opened from a private link that expires after 15 minutes

Transfer budget changes budget amounts only. No real money moves.

## Run it

You need Node.js 22 or later and Python 3. There is nothing to install.

```
npm start
```

Then open http://localhost:8123.

When run this way, data stays in your browser, and voice notes, bill photos and unclear messages are not available. They need the server described under "Not built yet".

## Test it

```
npm test
```

`tests/ui.test.py` checks the screens in Chrome. It needs Playwright for Python, and the app must be running.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Chat and dashboard |
| `engine.js` | Reads messages, does all budget maths and writes replies |
| `gemini.js` | Server-only Gemini connection for voice, bills and unclear text; not yet tested with a real key |
| `tests/` | Automated tests |

Totals always come from saved records, never from the AI.

## Not built yet

- Server and database, so that voice, bills and accounts work online
- WhatsApp connection and automatic accounts from a WhatsApp number
- Payments

## Keys

Never commit API keys. Copy `.env.example` to `.env` and put the key there. `.env` is ignored by Git.
