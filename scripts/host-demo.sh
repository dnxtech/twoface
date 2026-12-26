#!/usr/bin/env bash
# Puts demo/ on Railway and checks that it sees real visitor addresses. THIS MAKES THE DEMO PUBLIC.
# Run after `railway login`. Only the demo/ folder is uploaded.
set -euo pipefail
cd "$(dirname "$0")/.."
R="${RAILWAY:-$HOME/.railway-cli/node_modules/.bin/railway}"
"$R" whoami >/dev/null 2>&1 || { echo "Sign in first: $R login"; exit 1; }

"$R" status >/dev/null 2>&1 || "$R" init --name twoface-demo
"$R" add --service demo --variables "CLIENT_IP_HEADER=x-real-ip"
"$R" up demo --path-as-root --service demo --ci
URL=$("$R" domain --service demo --json | grep -oE 'https://[A-Za-z0-9.-]+' | head -1)
[ -n "$URL" ] || { echo "No public address found; run: $R domain --service demo"; exit 1; }
echo "Demo address: $URL"
sleep 15

mine=$(curl -fsS "$URL/whoami")
forged=$(curl -fsS -H 'X-Real-IP: 192.0.2.1' "$URL/whoami")
[ "$mine" = "$forged" ] || { echo "STOP: the host passes a forged address through. Take the demo down."; exit 1; }
echo "OK: visitors are told apart, and a forged header is ignored."
cat <<NEXT

Next, publish the clean release for this address (RELEASE_PK = the testnet key, for this command only):
  node companion/src/publish.ts 0xe7f3Be296734f850Eb65C120D3e3463540f48B8E $URL $URL/app.js $URL/page.js
then add to "publishers" in companion/twoface.config.json:
  "$URL": "0xcCea8CF07421d5fce2e5Ff0ba3245f138Aa18f13"
NEXT
