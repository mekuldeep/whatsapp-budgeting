#!/usr/bin/env bash
# Puts Hisaab live on Cloudflare: bash deploy.sh
# Safe to run again: it uploads the latest code and keeps saved data and secrets.
set -euo pipefail
cd "$(dirname "$0")"
say() { printf '\n\033[1;32m%s\033[0m\n' "$1"; }
stop() { printf '\n\033[1;31m%s\033[0m\n' "$1" >&2; exit 1; }

# Uses a Node version that is already installed. It never installs or removes one.
new_enough() { command -v node >/dev/null && node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)'; }
if ! new_enough; then
  NVM="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  if [ -s "$NVM" ]; then set +eu; . "$NVM" --no-use; nvm use 22 >/dev/null 2>&1 || nvm use 24 >/dev/null 2>&1; set -eu; fi
  new_enough || stop "This needs Node 22.19 or newer. Install one with nvm, then run this again."
fi
echo "Using Node $(node --version)"
ACCOUNT="$(sed -n 's/.*"account_id": *"\([0-9a-f]*\)".*/\1/p' wrangler.jsonc)" # the only account this may deploy to
export WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true

say "1 of 4  Installing the project's packages"
npm install --no-fund --no-audit

say "2 of 4  Cloudflare sign-in"
if ! npx wrangler whoami 2>/dev/null | grep -q "$ACCOUNT"; then
  echo "Your browser will open. Sign in to the Cloudflare account that has Hisaab and press Allow."
  npx wrangler login
  npx wrangler whoami 2>/dev/null | grep -q "$ACCOUNT" || stop "That was a different Cloudflare account. Run 'npx wrangler logout', then run this again."
fi

say "3 of 4  Uploading the app"
npx wrangler deploy

say "4 of 4  Access code"
if npx wrangler secret list 2>/dev/null | grep -q '"APP_ACCESS_CODE"'; then
  echo "An access code is already set."
else
  while :; do
    read -rsp "Make up an access code for you and your team (8 or more characters, hidden while you type): " CODE; echo
    if [ "${#CODE}" -ge 8 ]; then break; fi
    echo "That is too short."
  done
  printf '%s' "$CODE" | npx wrangler secret put APP_ACCESS_CODE
  unset CODE
fi
say "AI keys (press Enter to skip any)"
SET="$(npx wrangler secret list 2>/dev/null || true)"
add_key() { # name, what it is for
  if grep -q "\"$1\"" <<<"$SET"; then echo "$1 is already set."; return; fi
  local KEY=""
  read -rsp "Paste $1, for $2 (hidden): " KEY || true; echo
  KEY="$(tr -d '[:space:]' <<<"$KEY")"
  if [ -z "$KEY" ]; then echo "Skipped."; return; fi
  printf '%s' "$KEY" | npx wrangler secret put "$1"
}
add_key ANTHROPIC_API_KEY "bills and unclear messages"
add_key SARVAM_API_KEY "voice notes"
add_key GEMINI_API_KEY "a free test of all three, used only where the keys above are missing"

say "Done. Open https://hisaab.digidoers-leads.workers.dev"
echo "To replace a key later: npx wrangler secret put NAME"
