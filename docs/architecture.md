# How it works

A message goes through the same steps wherever it comes from. The web chat uses them now, and a WhatsApp webhook can call the same service later.

1. `src/server.js` checks who is asking and passes the message on.
2. `src/service.js` loads the account and locks it, so two quick messages cannot overwrite each other.
3. `src/core/engine.js` reads the message with fixed rules, updates the budgets and writes the reply.
4. If the rules cannot read it, or it is a voice note or bill, `src/ai` turns it into a small JSON instruction. The engine checks it before using it.
5. `src/store.js` saves only what changed.

## Files

| Path | Purpose |
| --- | --- |
| `src/core/engine.js` | Language rules, budget maths and replies; no network or database |
| `src/service.js` | Accounts, messages, dashboard changes and limits |
| `src/server.js` | Web API and pages |
| `src/store.js`, `src/db.js` | Reading and saving in Postgres |
| `src/ai/` | AI providers; `index.js` chooses one |
| `db/schema.sql` | Tables |
| `public/` | Chat and dashboard pages |

## Rules worth keeping

- **Totals come from saved entries, never from the AI.**
- **An unclear bill total is confirmed before saving.**
- **A phone number never opens an account.** Each web session gets a new one, so typing someone's number shows nothing of theirs.
- **Links and sessions are stored only as hashes.**
- **Bill photos and recordings are used once and not stored.** Only their details are.
- **A repeated message is answered once.** WhatsApp can deliver the same message twice.
- **Dates are Indian dates,** wherever the server runs.

## Changing the AI

Add a file in `src/ai` with the same three functions as `gemini.js` (`text`, `bill` and `voice`), then choose it in `src/ai/index.js`. For Claude with Sarvam, `voice` would send the recording to Sarvam and the resulting text to Claude.

## Not built yet

- WhatsApp connection, and accounts created from a WhatsApp user
- Automatic month-end messages, which need WhatsApp's approved templates
- Payments and plan limits
- Saved bill photos, family sharing and an admin page

Each message loads all of a user's entries. That is fine for thousands of entries per person, and should be changed to load by month before heavy use.
