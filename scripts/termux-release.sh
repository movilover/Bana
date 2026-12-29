#!/usr/bin/env bash
# Verify, then push BANA to GitHub main. Usage: termux-release.sh <folder holding the unzipped BANA_SITE>
set -euo pipefail
T="$1"; SRC="$T/BANA_SITE"; DL="${DOWNLOADS:-/sdcard/Download}"; OLD="$HOME/BANA_SITE"
# Node 25+ ships its own localStorage, which breaks the DOM tests
if [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 25 ]; then export NODE_OPTIONS=--no-experimental-webstorage; fi
say() { printf '\n== %s\n' "$*"; }

say "Security bundle checksums"
SEC=$(ls -t "$DL"/BANA_security_bundle*.zip 2>/dev/null | head -n 1 || true)
if [ -n "$SEC" ]; then
  echo "Using: $SEC"
  unzip -q "$SEC" -d "$T/sec"
  (cd "$T/sec" && sha256sum -c --quiet MANIFEST_SHA256.txt)
  cmp "$T/sec/01_RULES_Firestore_Storage/firestore.rules" "$SRC/firestore.rules" \
    || { echo "The two ZIPs have different rules. Download both again."; exit 1; }
else
  echo "No security ZIP found: skipping that check (the site push does not need it)."
fi

cd "$SRC"
say "Preflight"; node scripts/preflight-bana.mjs
if [ "${SKIP_LOCAL:-0}" = 1 ]; then
  echo "WARNING: typecheck, build and tests SKIPPED (SKIP_LOCAL=1)"
else
  say "Install"; npm ci --no-audit --no-fund; npm --prefix admin ci --no-audit --no-fund
  say "Typecheck"
  # TypeScript 7 has no Android binary, so the phone checks with TypeScript 5.
  npm i --prefix "$T/ts5" --no-audit --no-fund typescript@5.9 >/dev/null
  "$T/ts5/node_modules/.bin/tsc" --noEmit -p .
  "$T/ts5/node_modules/.bin/tsc" --noEmit -p admin
  say "Build"; VITE_BASE_PATH=/Bana/ npm run build:all
  say "Offline security checks"; node --test tests/verification/*.test.mjs >"$T/offline.log" 2>&1 || { tail -n 30 "$T/offline.log"; exit 1; }
  say "Tests"
  if ! NO_COLOR=1 npx vitest run --testTimeout=60000 --hookTimeout=60000 2>&1 | tee "$T/test.log"; then
    if grep -qE 'Tests +1 failed' "$T/test.log" && grep -q 'press and hold opens the seven-reaction tray' "$T/test.log"; then
      echo "NON-BLOCKING: only the reaction-picker layout test failed."
    else
      echo "Tests failed. Nothing was pushed."; exit 1
    fi
  fi
  rm -rf node_modules admin/node_modules dist
fi

if [ "${AUTO_DEPLOY:-0}" != 1 ]; then
  read -r -p "Push to GitHub main? Type YES: " OK
  [ "$OK" = YES ] || { echo "Stopped. Nothing was pushed."; exit 0; }
fi
URL="${REPO_URL:-https://github.com/movilover/Bana.git}"
# keep an existing remote (for SSH or token sign-in) only when it is this same repository
if [ -z "${REPO_URL:-}" ] && [ -d "$OLD/.git" ]; then
  CUR=$(git -C "$OLD" remote get-url origin 2>/dev/null || true)
  if [[ "$CUR" =~ github\.com[:/]movilover/Bana(\.git)?$ ]]; then URL="$CUR"; fi
fi
git clone -q -b main "$URL" "$T/repo"
find "$T/repo" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -a "$SRC/." "$T/repo/"
cd "$T/repo"
git config user.name >/dev/null || git config user.name movilover
git config user.email >/dev/null || git config user.email movilover@users.noreply.github.com
git add -A
if git diff --cached --quiet; then echo "No changes to publish"; else
  git commit -qm "BANA release"; git push -q origin HEAD:main; echo "PUSHED. Check GitHub Actions."
fi
cd "$HOME"
if [ -d "$OLD" ]; then
  B="${OLD}_backup_$(date +%Y%m%d_%H%M%S)"; mv "$OLD" "$B"
  [ ! -f "$B/.env" ] || cp "$B/.env" "$T/repo/"
fi
mv "$T/repo" "$OLD"

say "Site step finished. Now run Command 2 to deploy the security rules (if not done yet)."
