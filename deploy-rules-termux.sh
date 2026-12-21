#!/data/data/com.termux/files/usr/bin/bash
# BANA — publish Firebase security rules + indexes from Termux (free Spark plan; Cloud Functions are NOT deployed).
#
#   bash deploy-rules-termux.sh              publishes firestore.rules + firestore.indexes.json
#   WITH_STORAGE=1 bash deploy-rules-termux.sh   ...and storage.rules (only if Firebase Storage is set up)
#   bash deploy-rules-termux.sh --check      only checks the files, publishes NOTHING
#
# SAFETY: this changes who can read/write your LIVE database. It asks you to type DEPLOY. Before the first time:
#   1) Firebase Console > Firestore > Rules: copy the CURRENT rules to a note (that is your rollback).
#   2) Ideally run the emulator rules tests first (npm run test:rules) on a PC.
set -u
cd "$(dirname "$0")" || exit 1
fail(){ printf '\nERROR: %s\n' "$*" >&2; exit 1; }
say(){ printf '%s\n' "$*"; }

for f in firestore.rules firestore.indexes.json firebase.json .firebaserc; do [ -f "$f" ] || fail "missing file: $f (run this inside the folder that contains the rules files)"; done
command -v node >/dev/null 2>&1 || { command -v pkg >/dev/null 2>&1 && pkg install -y nodejs; }
command -v node >/dev/null 2>&1 || fail "Node.js is required (pkg install nodejs-lts)"

PROJECT="$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('.firebaserc','utf8')).projects.default||'')}catch(e){}")"
[ -n "$PROJECT" ] || fail "no default project in .firebaserc"

# ---- local checks (no network) ----
node -e "const j=JSON.parse(require('fs').readFileSync('firestore.indexes.json','utf8'));const k=j.indexes.map(i=>i.collectionGroup+'|'+i.queryScope+'|'+i.fields.map(f=>f.fieldPath+':'+(f.order||f.arrayConfig)).join(','));if(new Set(k).size!==k.length){console.error('duplicate indexes');process.exit(1)}console.log('indexes OK: '+j.indexes.length+' composite indexes')" || fail "firestore.indexes.json is invalid"
[ -f scripts/validate-indexes.mjs ] && { node scripts/validate-indexes.mjs >/dev/null 2>&1 && say "validate-indexes.mjs OK" || fail "scripts/validate-indexes.mjs reported a problem"; }
grep -q "rules_version = '2'" firestore.rules || fail "firestore.rules does not look like a rules file"
OPEN="$(sed 's#//.*$##' firestore.rules | grep -cE ':[[:space:]]*if[[:space:]]+true[[:space:]]*;' || true)"
say "firestore.rules: $(wc -l < firestore.rules) lines, sha256 $(sha256sum firestore.rules | cut -c1-16)…, public-read rule lines ('if true'): $OPEN (reads of public data are expected; writes are never 'if true')"
say "Target project: $PROJECT"
[ "${1:-}" = "--check" ] && { say "Check finished. Nothing was published."; exit 0; }

# ---- tools + login ----
command -v firebase >/dev/null 2>&1 || { say "Installing firebase-tools (one time, a few minutes)…"; npm install -g firebase-tools --no-audit --no-fund || fail "could not install firebase-tools"; }
if ! firebase projects:list >/dev/null 2>&1; then
  say "Firebase login is needed (use the Google account that owns $PROJECT). Open the link, copy the code back here."
  firebase login --no-localhost || fail "login failed"
fi

say
say "About to publish to the LIVE project: $PROJECT"
say "  - firestore.rules + firestore.indexes.json$([ "${WITH_STORAGE:-0}" = "1" ] && echo ' + storage.rules')"
say "  Backup first: https://console.firebase.google.com/project/$PROJECT/firestore/rules  (copy the current rules to a note)"
printf 'Type DEPLOY to continue (anything else cancels): '
read -r ANSWER
[ "$ANSWER" = "DEPLOY" ] || { say "Cancelled. Nothing was published."; exit 1; }

STAMP="$(date +%Y%m%d_%H%M%S)"
mkdir -p rules-deploy-log
{ echo "time=$STAMP project=$PROJECT"; sha256sum firestore.rules firestore.indexes.json storage.rules 2>/dev/null; } > "rules-deploy-log/deploy_$STAMP.txt"

firebase deploy --only firestore:rules,firestore:indexes --project "$PROJECT" || fail "Firestore rules/indexes deploy failed. Nothing else was changed. Rollback = paste your backed-up rules in the Console."
if [ "${WITH_STORAGE:-0}" = "1" ]; then
  [ -f storage.rules ] || fail "storage.rules missing"
  firebase deploy --only storage --project "$PROJECT" || say "NOTE: storage rules were not published (is Firebase Storage set up in this project?). Firestore rules ARE live."
fi
say
say "Done. Firestore rules are live. Log saved in rules-deploy-log/deploy_$STAMP.txt"
say "Rollback: Console > Firestore > Rules > History (pick the previous version) > Publish."
say "Now test the site: login, create a post, like, notifications, Reels dislike, Admin > Monetization."
