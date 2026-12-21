#!/data/data/com.termux/files/usr/bin/bash
# =====================================================================================
#  BANA — ONE-COMMAND DEPLOY (Termux)  ·  User Site + Admin/Super Admin Panel  ->  GitHub Pages
#
#  Works straight from the ZIP (no manual unzip needed):
#     bash deploy-all-termux.sh [path/to/User_and_Admin_Plan_Final.zip]
#
#  What it does, in order (each step stops with a clear message if something is wrong):
#    1. checks storage access and installs git / nodejs / unzip / curl if missing
#    2. finds the ZIP (argument -> BANA_ZIP -> newest User_and_Admin_Plan*.zip in Download)
#    3. verifies the ZIP (integrity, required files, correct/latest version)
#    4. unpacks it into a clean temporary folder
#    5. runs the offline pre-flight (export check + 172-test verification suite)
#    6. pushes to  github.com/movilover/Bana  and publishes GitHub Pages (asks ONLY for your token:
#       scopes `repo` + `workflow`; it is typed hidden, never saved)   [uses bana-oneshot-deploy.sh]
#    7. waits for the build and checks that BOTH pages answer HTTP 200:
#         https://movilover.github.io/Bana/          (User Site)
#         https://movilover.github.io/Bana/admin/    (Admin / Super Admin Panel)
#
#  It does NOT publish Firebase rules or Cloud Functions (separate, confirmed step).
#  Switches (env):  BANA_GH_USER  BANA_REPO  BANA_ZIP  SKIP_PREFLIGHT=1  BANA_DRY_RUN=1 (stop before pushing)
# =====================================================================================
set -u
OWNER="${BANA_GH_USER:-movilover}"
REPO="${BANA_REPO:-Bana}"
BASE="https://$OWNER.github.io/$REPO"
UNPACK="${BANA_UNPACK_DIR:-$HOME/bana-unpacked}"
RESULT="$HOME/bana-deploy-result.txt"

c_b=$'\033[1m'; c_ok=$'\033[32m'; c_bad=$'\033[31m'; c_dim=$'\033[2m'; c_off=$'\033[0m'
step(){ printf '\n%s[%s] %s%s\n' "$c_b" "$1" "$2" "$c_off"; }
ok(){   printf '  %s✔%s %s\n' "$c_ok" "$c_off" "$*"; }
info(){ printf '  %s%s%s\n' "$c_dim" "$*" "$c_off"; }
die(){  printf '\n%s✖ %s%s\n' "$c_bad" "$*" "$c_off" >&2; printf 'FAILED: %s\n' "$*" > "$RESULT"; exit 1; }

# ---------- 1. tools ----------
step 1/7 "Checking tools and storage"
if [ ! -d "$HOME/storage/downloads" ] && [ ! -d /sdcard/Download ]; then
  info "Storage permission needed once - tap ALLOW on the popup..."
  command -v termux-setup-storage >/dev/null 2>&1 && termux-setup-storage
  for _ in $(seq 1 30); do [ -d "$HOME/storage/downloads" ] && break; sleep 1; done
fi
NEED=""; for t in git node unzip curl; do command -v "$t" >/dev/null 2>&1 || NEED="$NEED $t"; done
if [ -n "$NEED" ]; then
  command -v pkg >/dev/null 2>&1 || die "Missing tools:$NEED (install them, then run again)"
  info "installing:$NEED"; yes | pkg install -y git nodejs unzip curl >/dev/null 2>&1
  for t in git node unzip curl; do command -v "$t" >/dev/null 2>&1 || die "Could not install $t. Run: pkg update && pkg install $t"; done
fi
NODE_MAJOR="$(node -v | sed 's/v\([0-9]*\).*/\1/')"
[ "${NODE_MAJOR:-0}" -ge 22 ] || die "Node 22+ is required (found $(node -v)). Run: pkg install nodejs-lts"
ok "git, node $(node -v), unzip, curl ready"

# ---------- 2. find the ZIP ----------
step 2/7 "Locating the BANA ZIP"
ZIP="${1:-${BANA_ZIP:-}}"
if [ -z "$ZIP" ]; then
  for dir in "$HOME/storage/downloads" /sdcard/Download "$HOME/storage/shared/Download" "$HOME"; do
    [ -d "$dir" ] || continue
    CAND="$(ls -t "$dir"/User_and_Admin_Plan*.zip 2>/dev/null | head -1)"
    [ -n "$CAND" ] && { ZIP="$CAND"; break; }
  done
fi
[ -n "$ZIP" ] && [ -f "$ZIP" ] || die "ZIP not found. Put User_and_Admin_Plan_Final.zip in your Download folder (or pass its path as an argument)."
ok "using: $ZIP  ($(du -h "$ZIP" | cut -f1), $(date -r "$ZIP" '+%Y-%m-%d %H:%M'))"

# ---------- 3. verify the ZIP ----------
step 3/7 "Verifying the ZIP"
unzip -tq "$ZIP" >/dev/null 2>&1 || die "The ZIP is damaged or incomplete. Download it again."
LIST="$(unzip -Z1 "$ZIP")"
MISSING=""
for f in BANA_SITE/package.json BANA_SITE/package-lock.json BANA_SITE/index.html BANA_SITE/vite.config.ts BANA_SITE/src/main.tsx \
         BANA_SITE/admin/package.json BANA_SITE/admin/index.html BANA_SITE/admin/src/main.tsx BANA_SITE/scripts/build-all.mjs \
         BANA_SITE/scripts/verify-export.mjs BANA_SITE/scripts/github-deploy-helper.mjs BANA_SITE/bana-oneshot-deploy.sh \
         BANA_SITE/.github/workflows/deploy-pages.yml BANA_SITE/.github/workflows/ci-and-deploy.yml; do
  printf '%s\n' "$LIST" | grep -qx "$f" || MISSING="$MISSING $f"
done
[ -z "$MISSING" ] || die "This ZIP is incomplete. Missing:$MISSING"
printf '%s\n' "$LIST" | grep -qx 'BANA_SITE/docs/BANA_FINAL_AUDIT_REPORT.md' || die "This ZIP is an OLDER version. Use the newest User_and_Admin_Plan_Final.zip (delete old User_and_Admin_Plan*.zip files)."
printf '%s\n' "$LIST" | grep -qE 'node_modules/|\.env$|serviceAccount|adminsdk' && die "The ZIP contains node_modules or secret-looking files. Do not deploy it."
ok "complete, intact and latest ($(printf '%s\n' "$LIST" | grep -vc '/$') files; User Site + Admin Panel present)"

# ---------- 4. unpack ----------
step 4/7 "Unpacking into a clean folder"
rm -rf "$UNPACK" && mkdir -p "$UNPACK" || die "cannot create $UNPACK"
unzip -q "$ZIP" -d "$UNPACK" || die "unzip failed"
SRC="$UNPACK/BANA_SITE"
[ -f "$SRC/package.json" ] || die "unexpected ZIP layout"
ok "unpacked to $SRC"

# ---------- 5. pre-flight ----------
step 5/7 "Pre-flight checks (offline, ~1 minute)"
if [ "${SKIP_PREFLIGHT:-0}" = "1" ]; then info "skipped (SKIP_PREFLIGHT=1)"; else
  ( cd "$SRC" && node scripts/verify-export.mjs >"$UNPACK/preflight-export.log" 2>&1 ) || { tail -15 "$UNPACK/preflight-export.log"; die "Export check failed - not deploying."; }
  ok "export check: no problems"
  ( cd "$SRC" && npm run test:verification >"$UNPACK/preflight-tests.log" 2>&1 )
  TRC=$?
  # Node 22 prints "# pass 173" (TAP); Node 24 prints "ℹ pass 173" (spec). Decide by the EXIT CODE, read the counts from either.
  P="$(sed -nE 's/^[^A-Za-z0-9]*pass ([0-9]+)[[:space:]]*$/\1/p' "$UNPACK/preflight-tests.log" | tail -1)"
  F="$(sed -nE 's/^[^A-Za-z0-9]*fail ([0-9]+)[[:space:]]*$/\1/p' "$UNPACK/preflight-tests.log" | tail -1)"
  if [ "$TRC" -ne 0 ] || { [ -n "${F:-}" ] && [ "$F" != "0" ]; }; then
    tail -25 "$UNPACK/preflight-tests.log"; die "Verification tests failed (exit $TRC, pass=${P:-?} fail=${F:-?}) - not deploying."
  fi
  ok "verification suite: ${P:-all} passed, ${F:-0} failed"
fi

if [ "${BANA_DRY_RUN:-0}" = "1" ]; then
  printf '\n%sDRY RUN finished: everything up to the push is OK. Nothing was sent to GitHub.%s\n' "$c_ok" "$c_off"
  printf 'DRY RUN OK\n' > "$RESULT"; exit 0
fi

# ---------- 6. push + Pages ----------
step 6/7 "Publishing to github.com/$OWNER/$REPO (token needed: scopes repo + workflow)"
BANA_SRC="$SRC" BANA_GH_USER="$OWNER" BANA_REPO="$REPO" bash "$SRC/bana-oneshot-deploy.sh"
RC=$?
[ $RC -eq 0 ] || { printf 'DEPLOY FAILED rc=%s\n' "$RC" > "$RESULT"; die "GitHub deploy reported a problem (exit $RC). Read the message above - it explains the fix. Nothing else was changed."; }

# ---------- 7. confirm both pages are live ----------
step 7/7 "Confirming the live pages"
LIVE_OK=1
for u in "$BASE/" "$BASE/admin/"; do
  code="000"
  for _ in $(seq 1 18); do
    code="$(curl -s -o /dev/null -L -m 20 -w '%{http_code}' "$u?$(date +%s)")"
    [ "$code" = "200" ] && break; sleep 10
  done
  if [ "$code" = "200" ]; then ok "$u  ->  HTTP 200"; else LIVE_OK=0; printf '  %s✖%s %s  ->  HTTP %s (GitHub can take a few minutes; check again shortly)\n' "$c_bad" "$c_off" "$u" "$code"; fi
done
rm -rf "$UNPACK"
printf '\n%s================ RESULT ================%s\n' "$c_b" "$c_off"
if [ "$LIVE_OK" = "1" ]; then
  printf '%s  DEPLOYED.%s  User Site : %s/\n            Admin Panel: %s/admin/\n  Hard-refresh once (clear cache) to see the new design.\n' "$c_ok" "$c_off" "$BASE" "$BASE"
  printf 'DEPLOYED %s\nUser: %s/\nAdmin: %s/admin/\n' "$(date '+%F %T')" "$BASE" "$BASE" > "$RESULT"
else
  printf '  Pushed, but a page did not answer 200 yet. Wait 2-3 minutes and open the links; if still failing, send me the output above.\n'
  printf 'PUSHED, pages not confirmed %s\n' "$(date '+%F %T')" > "$RESULT"
fi
printf '  Reminder: delete the GitHub token you typed (Settings > Developer settings > Tokens).\n'
