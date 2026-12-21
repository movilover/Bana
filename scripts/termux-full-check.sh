#!/data/data/com.termux/files/usr/bin/bash
# =====================================================================================
#  BANA — Termux FULL CHECK (one command, runs everything, prints a final result table)
#
#  Usage (Termux):   bash /sdcard/Download/BANA_TERMUX_FULL_CHECK.sh
#  Optional:         bash BANA_TERMUX_FULL_CHECK.sh /path/to/BANA_SITE      (skip auto-search)
#  Switches (env):   SKIP_PKG=1 SKIP_INSTALL=1 SKIP_RULES=1 SKIP_AUDIT=1
#
#  What it does:  finds your unzipped project (folder "User_and_Admin_Plan"), copies it into Termux's own
#  home (shared storage cannot hold node_modules symlinks), installs dependencies, runs every check,
#  and writes RESULT.md + logs. A failing step NEVER stops the run: every step is attempted and reported.
#  It never deploys anything and never touches production data.
# =====================================================================================
set -u
export LC_ALL=C
export npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false
export npm_config_engine_strict=false CI=true
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}"

TS="$(date +%Y%m%d_%H%M%S)"
WORK="${BANA_WORK:-$HOME/bana_check}"
OUT="$WORK/results_$TS"
LOGS="$OUT/logs"
PROJ="$WORK/BANA_SITE"
TSV="$OUT/summary.tsv"
mkdir -p "$LOGS" "$WORK"
: > "$TSV"
: > "$OUT/failed.list"
START_ALL=$(date +%s)
N=0

c_ok=$'\033[32m'; c_bad=$'\033[31m'; c_warn=$'\033[33m'; c_dim=$'\033[2m'; c_b=$'\033[1m'; c_off=$'\033[0m'
say()  { printf '%s\n' "$*"; }
head1(){ printf '\n%s== %s ==%s\n' "$c_b" "$*" "$c_off"; }

fmt_dur(){ local s=$1; printf '%dm%02ds' $((s/60)) $((s%60)); }

detail_from_log(){ # $1 = log file -> short human detail
  local f="$1" d=""
  d="$(grep -E '^[^A-Za-z0-9]*(tests|pass|fail|skipped) [0-9]+[[:space:]]*$' "$f" 2>/dev/null | sed -E 's/^[^A-Za-z0-9]*//' | tr '\n' ' ')"
  [ -z "$d" ] && d="$(grep -E 'Tests +[0-9]+|Test Files +[0-9]+' "$f" 2>/dev/null | tr -s ' ' | tr '\n' ' ')"
  [ -z "$d" ] && d="$(grep -E 'ALL [0-9]+/[0-9]+|[0-9]+/[0-9]+ .*passed|"problems"|[Ii]ndexes? (OK|valid)|[0-9]+ (composite )?indexes' "$f" 2>/dev/null | tail -2 | tr -s ' ' | tr '\n' ' ')"
  [ -z "$d" ] && { local ne; ne="$(grep -c 'error TS' "$f" 2>/dev/null || true)"; [ "${ne:-0}" -gt 0 ] && d="${ne} TypeScript error(s)"; }
  [ -z "$d" ] && d="$(grep -v '^\s*$' "$f" 2>/dev/null | tail -1 | cut -c1-90)"
  printf '%s' "${d:0:110}"
}

record(){ # name status secs detail
  printf '%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$4" >> "$TSV"
  local col="$c_ok"
  case "$2" in FAIL|TIMEOUT) col="$c_bad";; WARN|SKIP) col="$c_warn";; esac
  printf '  %s%-8s%s %-34s %s%6s%s  %s\n' "$col" "$2" "$c_off" "$1" "$c_dim" "$(fmt_dur "$3")" "$c_off" "$4"
}

# step NAME TIMEOUT_SECONDS WORKDIR COMMAND...
step(){
  local name="$1" to="$2" dir="$3"; shift 3
  N=$((N+1)); local log; log="$LOGS/$(printf '%02d' $N)_${name//[^A-Za-z0-9_.-]/_}.log"
  local t0 t1 rc; t0=$(date +%s)
  [ -n "${BANA_TIMEOUT_CAP:-}" ] && [ "$to" -gt "$BANA_TIMEOUT_CAP" ] && to="$BANA_TIMEOUT_CAP"
  say "${c_dim}-> $name  (limit $(fmt_dur "$to"))${c_off}"
  ( cd "$dir" && timeout "$to" "$@" ) > "$log" 2>&1; rc=$?
  t1=$(date +%s)
  if   [ $rc -eq 0 ];   then record "$name" PASS $((t1-t0)) "$(detail_from_log "$log")"
  elif [ $rc -eq 124 ]; then record "$name" TIMEOUT $((t1-t0)) "exceeded time limit"; echo "$name|$log" >> "$OUT/failed.list"
  else                       record "$name" FAIL $((t1-t0)) "exit $rc: $(detail_from_log "$log")"; echo "$name|$log" >> "$OUT/failed.list"; fi
  return $rc
}
skip(){ N=$((N+1)); record "$1" SKIP 0 "$2"; }

finish(){
  local END_ALL; END_ALL=$(date +%s)
  local pass fail warn skp
  pass=$(grep -c $'\tPASS\t' "$TSV"); fail=$(grep -cE $'\t(FAIL|TIMEOUT)\t' "$TSV")
  warn=$(grep -c $'\tWARN\t' "$TSV"); skp=$(grep -c $'\tSKIP\t' "$TSV")
  local R="$OUT/RESULT.md"
  {
    echo "# BANA Termux check — $TS"
    echo
    echo "Duration: $(fmt_dur $((END_ALL-START_ALL)))  |  PASS $pass · FAIL $fail · WARN $warn · SKIP $skp"
    echo
    echo "Project: \`${SRC:-unknown}\` (copied to \`$PROJ\`)"
    echo "Version marker: ${VERSION_NOTE:-unknown}"
    echo "firestore.rules sha256: ${RULES_SHA:-n/a}"
    echo "Node: $(node -v 2>/dev/null || echo none) · npm: $(npm -v 2>/dev/null || echo none) · Java: $(java -version 2>&1 | head -1 || true) · firebase-tools: $(firebase --version 2>/dev/null | tail -1 || echo none)"
    echo "Device: $(uname -m) · $(uname -sr)"
    echo
    echo "| Step | Status | Time | Detail |"
    echo "|---|---|---|---|"
    while IFS=$'\t' read -r n s t d; do echo "| $n | **$s** | $(fmt_dur "$t") | ${d//|//} |"; done < "$TSV"
    echo
    if [ "$fail" -gt 0 ]; then
      echo "## Failed steps — last lines of each log"
      while IFS='|' read -r nm lf; do
        echo; echo "### $nm"; echo '```'; tail -n 25 "$lf"; echo '```'
      done < "$OUT/failed.list"
    fi
    echo
    echo "## Not covered by this run (needs a PC / real device)"
    echo "- Browser E2E, responsive (Android/tablet/desktop), Light/Dark visuals, accessibility: Playwright/Chromium does not run on Termux."
    echo "- Anything marked SKIP above."
  } > "$R"

  # copy results where you can reach/share them
  local DEST=""
  for base in "$HOME/storage/downloads" "/sdcard/Download" "$HOME/storage/shared/Download"; do [ -d "$base" ] && { DEST="$base/BANA_TEST_RESULT_$TS"; break; }; done
  [ -z "$DEST" ] && DEST="$OUT"
  mkdir -p "$DEST" 2>/dev/null
  cp "$R" "$TSV" "$DEST"/ 2>/dev/null
  ( cd "$OUT" && zip -qr "$DEST/logs.zip" logs ) 2>/dev/null

  printf '\n%s================ FINAL RESULT ================%s\n' "$c_b" "$c_off"
  printf '  PASS %s%d%s   FAIL %s%d%s   WARN %d   SKIP %d      (time %s)\n' "$c_ok" "$pass" "$c_off" "$c_bad" "$fail" "$c_off" "$warn" "$skp" "$(fmt_dur $((END_ALL-START_ALL)))"
  if [ "$fail" -eq 0 ]; then say "  ${c_ok}No failing step.${c_off} (SKIP/WARN items and browser E2E still need review — see RESULT.md.)"
  else say "  ${c_bad}$fail step(s) failed.${c_off} Details + log tails are in RESULT.md."; fi
  say "  Report : $DEST/RESULT.md"
  say "  Logs   : $DEST/logs.zip"
  say "  -> Send me RESULT.md (and logs.zip if anything FAILED)."
  command -v termux-wake-unlock >/dev/null 2>&1 && termux-wake-unlock 2>/dev/null
}
trap 'say; say "Interrupted — writing partial report…"; finish; exit 130' INT TERM

# ------------------------------------------------------------------------------------------
head1 "0. Environment"
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock 2>/dev/null && say "  wake-lock on (screen may turn off; keep the charger connected)"
BAT="$(termux-battery-status 2>/dev/null | grep -o '"percentage": *[0-9]*' | grep -o '[0-9]*$' || true)"
[ -n "${BAT:-}" ] && [ "$BAT" -lt 30 ] && say "  ${c_warn}Battery ${BAT}% — connect a charger; this run can take 20-60 minutes.${c_off}"

if [ "${SKIP_PKG:-0}" != "1" ] && command -v pkg >/dev/null 2>&1; then
  say "  installing system packages (nodejs-lts git rsync zip unzip curl openjdk-21)…"
  yes | pkg install -y nodejs-lts git rsync zip unzip curl >"$LOGS/00_pkg_base.log" 2>&1
  if ! command -v java >/dev/null 2>&1; then
    yes | pkg install -y openjdk-21 >"$LOGS/00_pkg_java.log" 2>&1 || yes | pkg install -y openjdk-17 >>"$LOGS/00_pkg_java.log" 2>&1
  fi
fi
NODE_MAJOR="$(node -v 2>/dev/null | sed 's/v\([0-9]*\).*/\1/')"
if [ -z "${NODE_MAJOR:-}" ] || [ "$NODE_MAJOR" -lt 20 ]; then say "${c_bad}Node 20+ is required (found: $(node -v 2>/dev/null || echo none)). Run: pkg install nodejs-lts${c_off}"; record "environment: node>=20" FAIL 0 "node $(node -v 2>/dev/null || echo missing)"; finish; exit 1; fi
record "environment: node>=20" PASS 0 "node $(node -v), npm $(npm -v)"
command -v java >/dev/null 2>&1 && record "environment: java (emulator)" PASS 0 "$(java -version 2>&1 | head -1)" || record "environment: java (emulator)" WARN 0 "java missing: rules/emulator tests will fail"

# ------------------------------------------------------------------------------------------
head1 "1. Locating the project"
if [ ! -d "$HOME/storage/shared" ] && [ ! -d /sdcard ]; then
  say "  Storage permission is needed once. Tap ALLOW on the popup…"
  termux-setup-storage; for _ in $(seq 1 30); do [ -d "$HOME/storage/shared" ] && break; sleep 1; done
fi
ROOTS=()
if [ -n "${BANA_ROOTS:-}" ]; then IFS=: read -r -a ROOTS <<< "$BANA_ROOTS"; else ROOTS=("$HOME/storage/shared" "/sdcard" "$HOME"); fi

is_project(){ [ -f "$1/package.json" ] && [ -d "$1/src" ] && [ -f "$1/admin/package.json" ]; }
CANDS=()
add_cand(){ local d; d="$(cd "$1" 2>/dev/null && pwd -P)" || return; for x in "${CANDS[@]:-}"; do [ "$x" = "$d" ] && return; done; is_project "$d" && CANDS+=("$d"); }

if [ -n "${1:-}" ]; then add_cand "$1"; fi
if [ "${#CANDS[@]}" -eq 0 ]; then
  say "  searching for the folder named: User_and_Admin_Plan …"
  for r in "${ROOTS[@]}"; do
    [ -d "$r" ] || continue
    while IFS= read -r plan; do
      say "  found plan folder: $plan"
      while IFS= read -r pj; do add_cand "$(dirname "$pj")"; done < <(find "$plan" -maxdepth 6 -name package.json -not -path '*/node_modules/*' 2>/dev/null)
    done < <(find "$r" -maxdepth 7 -type d -name 'User_and_Admin_Plan' -not -path '*/Android/*' 2>/dev/null)
  done
fi
if [ "${#CANDS[@]}" -eq 0 ]; then
  say "  not found by folder name — searching storage for a BANA project (firestore.rules / admin / src)…"
  for r in "${ROOTS[@]}"; do
    [ -d "$r" ] || continue
    while IFS= read -r f; do add_cand "$(dirname "$f")"; done < <(find "$r" -maxdepth 9 -name firestore.rules -not -path '*/node_modules/*' -not -path '*/Android/*' 2>/dev/null)
    while IFS= read -r f; do add_cand "$(dirname "$f")"; done < <(find "$r" -maxdepth 9 -type f -name package.json -path '*/BANA*' -not -path '*/node_modules/*' -not -path '*/admin/*' -not -path '*/backend/*' -not -path '*/functions/*' -not -path '*/Android/*' 2>/dev/null)
  done
fi
if [ "${#CANDS[@]}" -eq 0 ]; then
  say "${c_bad}Project not found.${c_off} Run again with the folder path, e.g.:"
  say "  bash BANA_TERMUX_FULL_CHECK.sh /sdcard/Download/User_and_Admin_Plan/BANA_SITE"
  record "locate project" FAIL 0 "not found"; finish; exit 1
fi
# prefer: has rules + newest static-rules test (= latest release), then newest mtime
SRC=""; BEST=-1
for d in "${CANDS[@]}"; do
  score=0; [ -f "$d/firestore.rules" ] && score=$((score+2)); [ -f "$d/tests/verification/rules-static.logic.test.mjs" ] && score=$((score+4))
  mt="$(stat -c %Y "$d/package.json" 2>/dev/null || echo 0)"; key=$((score*10000000000 + mt))
  say "  candidate: $d  (score $score)"; [ "$key" -gt "$BEST" ] && { BEST=$key; SRC="$d"; }
done
say "  ${c_b}using:${c_off} $SRC"
if   [ -f "$SRC/tests/verification/rules-static.logic.test.mjs" ]; then VERSION_NOTE="LATEST (security bundle merged)"
elif [ -f "$SRC/firestore.rules" ]; then VERSION_NOTE="has rules, but older than the latest build"
else VERSION_NOTE="OLD build WITHOUT security files — use BANA_FINAL_RELEASE.zip from the latest chat"; fi
say "  version: $VERSION_NOTE"
[ -f "$SRC/firestore.rules" ] && RULES_SHA="$(sha256sum "$SRC/firestore.rules" | cut -c1-16)…" || RULES_SHA="missing"
record "locate project" PASS 0 "$VERSION_NOTE"

say "  copying into Termux home (shared storage cannot hold node_modules)…"
mkdir -p "$PROJ"
if command -v rsync >/dev/null 2>&1; then rsync -a --delete --exclude node_modules --exclude dist --exclude .git "$SRC"/ "$PROJ"/ >"$LOGS/01_copy.log" 2>&1
else (cd "$SRC" && tar --exclude=node_modules --exclude=dist --exclude=.git -cf - .) | (cd "$PROJ" && tar -xf -) >"$LOGS/01_copy.log" 2>&1; fi
[ -f "$PROJ/package.json" ] && record "copy project to Termux home" PASS 0 "$PROJ" || { record "copy project to Termux home" FAIL 0 "copy failed"; finish; exit 1; }

# ------------------------------------------------------------------------------------------
head1 "2. Fast checks (pure Node — no dependencies needed)"
cd "$PROJ" || exit 1
step "verification suite (170 expected)"  900  "$PROJ" npm run test:verification
step "providers tests"                    300  "$PROJ" npm run test:providers
step "storage tests"                      300  "$PROJ" npm run test:storage
step "firestore indexes validate"         120  "$PROJ" npm run validate:indexes
step "export verifier"                    180  "$PROJ" npm run verify:export

# ------------------------------------------------------------------------------------------
head1 "3. Installing dependencies (npm ci; falls back to npm install)"
declare -A OK
inst(){ # key dir
  local key="$1" dir="$PROJ/$2"; [ "$2" = "." ] && dir="$PROJ"
  if [ "${SKIP_INSTALL:-0}" = "1" ]; then OK[$key]=1; skip "npm ci ($key)" "SKIP_INSTALL=1"; return; fi
  [ -f "$dir/package.json" ] || { OK[$key]=0; skip "npm ci ($key)" "no package.json"; return; }
  if step "npm ci ($key)" 2400 "$dir" npm ci --no-audit --no-fund --loglevel=error; then OK[$key]=1
  else
    say "   ${c_warn}npm ci failed — retrying with npm install${c_off}"
    if step "npm install fallback ($key)" 2400 "$dir" npm install --no-audit --no-fund --loglevel=error; then OK[$key]=1; else OK[$key]=0; fi
  fi
}
inst root .; inst admin admin; inst backend backend; inst functions functions; inst security tests/security

need(){ [ "${OK[$1]:-0}" = "1" ] && return 0; skip "$2" "dependencies for '$1' not installed"; return 1; }

# ------------------------------------------------------------------------------------------
head1 "4. Type-check and builds"
need root "type-check: user site (tsc)"      && step "type-check: user site (tsc)"   1200 "$PROJ" npm run lint
need admin "type-check: admin (tsc)"         && step "type-check: admin (tsc)"       1200 "$PROJ" npm --prefix admin run lint
need functions "type-check: functions (tsc)" && step "type-check: functions (tsc)"   900 "$PROJ" npm --prefix functions run lint
need root "build: user site (vite)"          && step "build: user site (vite)"       1800 "$PROJ" npm run build
need admin "build: admin (vite)"             && step "build: admin (vite)"           1800 "$PROJ" npm --prefix admin run build
need functions "build: functions (tsc)"      && step "build: functions (tsc)"         900 "$PROJ" npm --prefix functions run build
need backend "backend build + calling tests" && step "backend build + calling tests" 1800 "$PROJ" npm run test:backend

head1 "5. DOM / component tests (vitest + jsdom)"
need root "DOM tests: user site"             && step "DOM tests: user site"          1800 "$PROJ" npm run test:ui:dom
need admin "DOM tests: admin"                && step "DOM tests: admin"              1800 "$PROJ" npm run test:admin:dom

# ------------------------------------------------------------------------------------------
head1 "6. Firebase rules — emulator tests (13 files incl. new round3)"
if [ "${SKIP_RULES:-0}" = "1" ]; then skip "rules tests (emulator)" "SKIP_RULES=1"
elif [ "${OK[security]:-0}" != "1" ]; then skip "rules tests (emulator)" "tests/security dependencies not installed"
else
  if ! command -v firebase >/dev/null 2>&1; then
    step "install firebase-tools (global)" 2400 "$PROJ" npm install -g firebase-tools --no-audit --no-fund --loglevel=error
  fi
  if command -v firebase >/dev/null 2>&1 && command -v java >/dev/null 2>&1; then
    step "rules tests (emulator)" 2700 "$PROJ" env CI=true npm run test:rules
  else
    skip "rules tests (emulator)" "need firebase CLI + java (see environment lines above)"
  fi
fi

# ------------------------------------------------------------------------------------------
head1 "7. Dependency audit (informational)"
if [ "${SKIP_AUDIT:-0}" = "1" ]; then skip "npm audit" "SKIP_AUDIT=1"; else
  for k in root:. admin:admin backend:backend functions:functions; do
    key="${k%%:*}"; dir="${k##*:}"; [ "${OK[$key]:-0}" = "1" ] || continue
    N=$((N+1)); log="$LOGS/$(printf '%02d' $N)_audit_$key.log"; t0=$(date +%s)
    ( cd "$PROJ/$dir" && timeout 300 npm audit --omit=dev --audit-level=high ) >"$log" 2>&1; rc=$?; t1=$(date +%s)
    if [ $rc -eq 0 ]; then record "npm audit ($key, high+)" PASS $((t1-t0)) "no high/critical issues"
    else record "npm audit ($key, high+)" WARN $((t1-t0)) "$(grep -E 'vulnerabilities|found' "$log" | tail -1 | cut -c1-90)"; fi
  done
fi

head1 "8. Browser / E2E"
skip "browser E2E, responsive, Light/Dark, a11y" "not possible on Termux (no Chromium for Playwright) — run on a PC"

finish
