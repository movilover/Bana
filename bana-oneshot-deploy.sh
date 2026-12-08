#!/data/data/com.termux/files/usr/bin/bash
# BANA one-command deploy (Termux).
#
#   1. finds the newest User_and_Admin_Plan*.zip on the phone and refuses an OLD copy,
#   2. unzips it into a clean staging folder and checks every required file,
#   3. CLONES the real GitHub repository (so the push is never "rejected" for unrelated history),
#   4. copies the project over the clone, commits and pushes (never a force push),
#   5. switches GitHub Pages to "GitHub Actions" and watches the build, printing any failed step.
#
# Optional environment variables:
#   BANA_GH_TOKEN  token (otherwise it is asked for, hidden)   BANA_GH_USER  GitHub user (default movilover)
#   BANA_REPO      repository name (default Bana)             BANA_ZIP       exact zip path to use
# The token is given to git only through a temporary helper that is deleted at the end; it is never saved.

OWNER="${BANA_GH_USER:-movilover}"
REPO="${BANA_REPO:-Bana}"
SLUG="$OWNER/$REPO"
REMOTE_URL="${BANA_REMOTE_URL:-https://github.com/$SLUG.git}"
WORK="${BANA_WORK_DIR:-$HOME/bana-deploy}"
BRANCH="main"
VERSION_MARKER="BANA_SITE/src/pages/CommentsPage.tsx"   # exists only in this update (Comments page, Audio, Stories, Reel editor)
OLD_POPUP_FILE="BANA_SITE/src/components/auth/OnboardingModal.tsx"   # the profile popup: must NOT be in the zip

say()  { printf '%s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

# ---------- 0. tools ----------
for t in git node unzip; do
  command -v "$t" >/dev/null 2>&1 || { say "Installing $t ..."; pkg install -y "$([ "$t" = node ] && echo nodejs || echo "$t")" >/dev/null 2>&1 || true; }
  command -v "$t" >/dev/null 2>&1 || fail "$t is not installed. Run: pkg install -y git nodejs unzip"
done

# ---------- 1. find the zip ----------
find_zip() {
  if [ -n "${BANA_ZIP:-}" ]; then [ -f "$BANA_ZIP" ] && printf '%s\n' "$BANA_ZIP"; return; fi
  for d in "$HOME/storage/downloads" "$HOME/storage/shared/Download" "$HOME/storage/shared" "$HOME" "$PWD"; do
    [ -d "$d" ] || continue
    ls -t "$d"/User_and_Admin_Plan*.zip 2>/dev/null
  done
}
ZIP=""; STALE=""
while IFS= read -r z; do
  [ -n "$z" ] || continue
  unzip -Z1 "$z" 2>/dev/null | grep -qx 'BANA_SITE/package.json' || continue
  # accept only the NEW version: it has the new page AND no longer has the profile popup file
  if unzip -Z1 "$z" 2>/dev/null | grep -qx "$VERSION_MARKER" && ! unzip -Z1 "$z" 2>/dev/null | grep -qx "$OLD_POPUP_FILE"; then ZIP="$z"; break; else STALE="$z"; fi
done < <(find_zip)

if [ -z "$ZIP" ]; then
  if [ -n "$STALE" ]; then
    fail "The zip I found is the OLD version (it still has the profile popup / misses the update): $STALE
       Delete it, put the NEW User_and_Admin_Plan_Update.zip in your Download folder, and run this again."
  fi
  if [ ! -d "$HOME/storage/downloads" ]; then
    termux-setup-storage 2>/dev/null || true
    fail "Storage access was not set up. Allow the permission popup, then run the same command again."
  fi
  fail "No User_and_Admin_Plan*.zip found in your Download folder. Download the zip first, then run again."
fi
say "Using zip : $ZIP"
say "Modified  : $(date -r "$ZIP" '+%Y-%m-%d %H:%M' 2>/dev/null || echo unknown)   Size: $(du -h "$ZIP" | cut -f1)"

# ---------- 2. unzip + preflight ----------
STAGE="$WORK/stage"
rm -rf "$STAGE"; mkdir -p "$STAGE"
unzip -q -o "$ZIP" -d "$STAGE" || fail "Could not unzip the file (is the download complete?)."
SRC="$STAGE/BANA_SITE"
[ -d "$SRC" ] || fail "The zip has no BANA_SITE folder."

[ ! -e "$SRC/src/components/auth/OnboardingModal.tsx" ] || fail "this zip still contains the profile popup (OnboardingModal). Use the newest User_and_Admin_Plan_Update.zip."
if grep -rqs "OnboardingModal" "$SRC/src"; then fail "the profile popup is still referenced in the code. Nothing was pushed."; fi
for f in package.json package-lock.json index.html vite.config.ts tsconfig.json src/main.tsx src/App.tsx src/pages/ReelsPage.tsx src/lib/reelFit.ts \
         src/pages/CommentsPage.tsx src/pages/AudioPage.tsx src/pages/DiscoverPage.tsx src/components/feed/StoryCarousel.tsx src/components/reels/ReelUploadModal.tsx \
         admin/package.json admin/index.html admin/src/main.tsx .github/workflows/deploy-pages.yml .github/workflows/ci-and-deploy.yml \
         scripts/build-all.mjs scripts/verify-export.mjs scripts/github-deploy-helper.mjs; do
  [ -e "$SRC/$f" ] || fail "required file is missing from the zip: $f"
done
( cd "$SRC" && node scripts/verify-export.mjs >"$WORK/preflight.txt" 2>&1 ) || { cat "$WORK/preflight.txt"; fail "preflight check failed. Nothing was pushed."; }
say "Preflight OK: every required file is present and no secret files were found."

# ---------- 3. token ----------
TOKEN="${BANA_GH_TOKEN:-}"
if [ -z "$TOKEN" ]; then
  printf 'Paste your GitHub token (typing is hidden), then press Enter: '
  read -r -s TOKEN; echo
fi
[ -n "$TOKEN" ] || fail "No token given."
export BANA_GH_TOKEN="$TOKEN" BANA_GH_USER="$OWNER" BANA_REPO_SLUG="$SLUG"

( cd "$SRC" && node scripts/github-deploy-helper.mjs check-token ) || fail "The token is not usable (see message above)."
( cd "$SRC" && node scripts/github-deploy-helper.mjs ensure-pages ) || true

ASKPASS="$(mktemp)"
printf '#!%s\ncase "$1" in\n*sername*) printf %%s "$BANA_GH_USER";;\n*) printf %%s "$BANA_GH_TOKEN";;\nesac\n' "$(command -v sh)" > "$ASKPASS"
chmod 700 "$ASKPASS"
trap 'rm -f "$ASKPASS"' EXIT
export GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0

# ---------- 4. clone the real repository, copy the project over it ----------
CLONE="$WORK/repo"
sync_and_commit() {
  # mirror the project into the clone (everything except .git), so removed files disappear too
  find "$CLONE" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} + || return 1
  cp -a "$SRC"/. "$CLONE"/ || return 1
  ( cd "$CLONE" && git add -A )
}

say
say "Cloning $SLUG ..."
rm -rf "$CLONE"
if ! git clone --quiet "$REMOTE_URL" "$CLONE" 2>"$WORK/clone-error.txt"; then
  cat "$WORK/clone-error.txt"
  fail "Could not clone $SLUG. Check that the repository name is exactly '$REPO' (set BANA_REPO=<name> if different) and that the token can access it."
fi
cd "$CLONE" || fail "clone folder missing"
git config user.name  "$OWNER"
git config user.email "$OWNER@users.noreply.github.com"
if git rev-parse --verify HEAD >/dev/null 2>&1; then
  CUR="$(git symbolic-ref --short HEAD 2>/dev/null || echo "$BRANCH")"
  [ "$CUR" = "$BRANCH" ] || say "NOTE: the repository's default branch is '$CUR'; the workflows run on '$BRANCH', so '$BRANCH' will be updated."
fi
git checkout -q -B "$BRANCH" 2>/dev/null || true

sync_and_commit || fail "could not copy the project into the repository folder."
CHANGED="$(git status --porcelain | wc -l | tr -d ' ')"
say "Files changed compared with GitHub: $CHANGED"

if [ "$CHANGED" -gt 0 ]; then
  git commit -q -m "BANA update $(date '+%Y-%m-%d %H:%M'): Comments page, Audio page, grouped Stories, Home redesign, Reel editor, profile popup removed" || fail "git commit failed."
  say "Pushing to $SLUG ($BRANCH) ..."
  if ! git push origin "HEAD:$BRANCH" 2>"$WORK/push-error.txt"; then
    # The remote moved while we worked: rebuild on top of its newest state and try once more (still no force push).
    say "First push was refused; refreshing from GitHub and retrying once ..."
    git fetch --quiet origin "$BRANCH" 2>/dev/null && git reset -q --hard "origin/$BRANCH" && sync_and_commit \
      && git commit -q -m "BANA update $(date '+%Y-%m-%d %H:%M')" \
      && git push origin "HEAD:$BRANCH" 2>"$WORK/push-error.txt" || {
        echo "----- GitHub said -----"; cat "$WORK/push-error.txt"; echo "-----------------------"
        fail "Push failed. If the message mentions 'workflow' scope: edit the token on GitHub and tick BOTH 'repo' and 'workflow'. If it mentions a protected branch: allow pushes to '$BRANCH' in the repository settings."
      }
  fi
else
  say "GitHub already has exactly this version. Re-running the Pages build so you still get a fresh deploy ..."
  node --input-type=module -e '
    const r = await fetch(`${process.env.BANA_API_BASE || "https://api.github.com"}/repos/${process.env.BANA_REPO_SLUG}/actions/workflows/deploy-pages.yml/dispatches`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.BANA_GH_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "bana-deploy" },
      body: JSON.stringify({ ref: "main" })
    });
    console.log(r.status === 204 ? "Build started." : `Could not start the build (HTTP ${r.status}). Open the Actions tab and press Run workflow.`);
  ' || true
fi

# ---------- 5. watch the build ----------
say
node scripts/github-deploy-helper.mjs wait
RC=$?

say
say "Open the site (hard-refresh once): https://$OWNER.github.io/$REPO/"
say "REMINDER: this token was typed on your phone. Delete it now: GitHub > Settings > Developer settings > Personal access tokens."
exit $RC
