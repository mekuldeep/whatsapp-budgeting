# How it works

A message goes through the same steps wherever it comes from. The web chat uses them now, and a WhatsApp webhook can call the same service later.

1. `src/http.js` checks who is asking and passes the message on.
2. `src/service.js` loads the account and locks it, so two quick messages cannot overwrite each other.
3. `src/core/engine.js` reads the message with fixed rules, updates the budgets and writes the reply.
4. If the rules cannot read it, or it is a voice note or bill, `src/ai` turns it into a small JSON instruction. The engine checks it before using it.
5. The store saves only what changed: `src/store.js` for Postgres, `src/cloudflare/store.js` on Cloudflare.

## Files

| Path | Purpose |
| --- | --- |
| `src/core/engine.js` | Language rules, budget maths and replies; no network or database |
| `src/core/report.js` | Understands report requests and collects the numbers |
| `src/report/pdf.js` | Draws the PDF with pdf-lib and fontkit; the Mukta font covers English and Hindi |
| `src/core/members.js` | Family members: only a name, no account. Finds who an expense was for and shows what was spent on them |
| `src/core/family.js` | Splitting with people found by email, requests, invite links, money owed; no network or database |
| `src/service.js` | Accounts, messages, dashboard changes and limits |
| `src/http.js` | Web API, shared by Node and Cloudflare |
| `src/server.js` | Runs the API and pages on Node |
| `src/store.js`, `src/db.js` | Reading and saving in Postgres |
| `src/cloudflare/` | Runs the same API on Cloudflare, with a small private database for each user |
| `wrangler.jsonc` | Cloudflare settings; holds no secrets |
| `src/whatsapp/format.js` | Turns replies into WhatsApp messages and refuses anything WhatsApp does not allow |
| `src/ai/` | AI providers; `index.js` chooses one |
| `db/schema.sql` | Tables |
| `public/` | Chat and dashboard pages; `backend.js` is the only file that talks to the server or microphone |
| `demo/` | Replaces `public/backend.js` in the practice page that runs without a server |

## Rules worth keeping

- **Totals come from saved entries, never from the AI.**
- **An unclear bill total is confirmed before saving.**
- **A phone number never opens an account.** Each web session gets a new one, so typing someone's number shows nothing of theirs.
- **Links and sessions are stored only as hashes.**
- **Bill photos and recordings are used once and not stored.** Only their details are.
- **The chat may use only what WhatsApp can send:** text, up to 3 buttons, a list of up to 10 rows, or one link button. `tests/whatsapp.test.mjs` checks every reply.
- **Old buttons stay tappable in WhatsApp,** so each carries a mark of the entry or question it belongs to.
- **Payment method is asked in the same message** that confirms an expense, and only when it was not typed, because each WhatsApp reply costs money.
- **A repeated message is answered once.** WhatsApp can deliver the same message twice.
- **Dates are Indian dates,** wherever the server runs.

## Changing the AI

`src/ai/index.js` has an order of providers for each job (`text`, `bill` and `voice`). Ones without a key are skipped, and if one is slow or fails the next is asked. To add a provider, add a file with the jobs it can do and put it in the order.

A voice note goes to Sarvam for the words, then through the same rules as typed text. Claude is asked only if the rules cannot read it.

## Not built yet

- WhatsApp connection, and accounts created from a WhatsApp user
- Automatic month-end messages, which need WhatsApp's approved templates
- Payments and plan limits
- Saved bill photos, family sharing and an admin page

Each message loads all of a user's entries. That is fine for thousands of entries per person, and should be changed to load by month before heavy use.

## Family sharing

- Each person keeps a separate account. An account never reads another one. It puts events (invite, share, refuse, paid back) in its own `outbox`, and the service delivers them to the other account, which updates its own books and shows a message.
- Every event has an id, and an account handles each id once, so a repeated delivery does nothing. Events from an account that was not accepted as a member are ignored.
- On Cloudflare, a `Phone` object for each number remembers its account and holds requests for people who have not joined yet, under their email and under the code in their invite link. Undelivered events are retried by an alarm. On Postgres, the `waiting` table holds them.
- The web chat asks `GET /api/updates?after=` for new messages every 5 seconds while the page is open. With WhatsApp these become normal messages, and need an approved template when the person has not written in the last 24 hours.
- People are found by email, which is proved at sign-in. A split with someone who is not connected yet waits in `wait` on that person, the bill stays whole, and the split goes out when they accept. Looking up an email tells only whether it has an account, at most 30 times a day.
- An invite link is `/#join=` and a code. The code brings the waiting request to whoever signs in after opening the link, so it also works with another email.

## Signing in on the web

- `src/signin.js`: signing in asks only for the email. Creating an account asks for a name, email and mobile number. Either way a one-time code goes to the email (`src/email.js`: Brevo if its key is set, otherwise a Gmail account over SMTP, otherwise Resend).
- The email is proved, so the email opens the account. The number is not proved: one number belongs to one email.
- A code works once, for 10 minutes and 5 tries. A new one can be asked for after 45 seconds, at most 5 times an hour. Only a salted hash is kept.
- Accounts made before emails were asked keep working where they are signed in, and are asked there to add an email. A new sign-in never opens such an account.
- **Log out** at the top of the web chat, or typing `log out`, signs out. It is only on the web: WhatsApp has no sign-in.
