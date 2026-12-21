#!/data/data/com.termux/files/usr/bin/bash
# BANA — deploy Firebase security rules from Termux (free Spark plan; Cloud Functions are NOT deployed).
# Deploys: firestore.rules, storage.rules, firestore.indexes.json  ->  project bana-a5770
# Usage:  bash deploy-termux.sh
set -e
cd "$(dirname "$0")"
command -v node >/dev/null || pkg install -y nodejs
command -v firebase >/dev/null || npm install -g firebase-tools
if ! firebase projects:list >/dev/null 2>&1; then
  echo "Firebase login needed (opens a link/code; use the same Google account that owns the project)."
  firebase login --no-localhost
fi
node scripts/validate-indexes.mjs || true
echo "About to publish rules to LIVE project bana-a5770. Press Enter to continue or Ctrl+C to cancel."
read -r _
firebase deploy --only firestore:rules,firestore:indexes,storage --project bana-a5770
echo "Done."
