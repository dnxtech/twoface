#!/usr/bin/env bash
# Runs every test. Needs Node 22.18+, Chrome and Foundry.
set -euo pipefail
cd "$(dirname "$0")/.."
FORGE=$(command -v forge || echo "$HOME/.foundry/bin/forge")
[ -x "$FORGE" ] || { echo "Foundry not found: https://getfoundry.sh"; exit 1; }
[ -d companion/node_modules ] || npm ci --prefix companion

echo "== companion"
npm test --prefix companion
npm run --prefix companion typecheck
echo "== demo and wallet hold"
node --test --test-timeout=60000 extension/test/gate.test.js demo/test/server.test.mjs
echo "== browser (headless Chrome)"
node --test --test-concurrency=1 --test-timeout=120000 extension/test/capture.test.js extension/test/e2e.test.js
echo "== contracts"
"$FORGE" test --root contracts
echo "All tests passed."
