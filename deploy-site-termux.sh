#!/data/data/com.termux/files/usr/bin/bash
# BANA (user site + admin) -> GitHub. GitHub Actions then builds and publishes both on GitHub Pages.
# Usage:  bash deploy-site-termux.sh            (asks for the repo URL the first time)
# One-command mode (all optional environment variables):
#   BANA_REPO_URL=https://github.com/<owner>/<repo>.git  BANA_GH_USER=<owner>  BANA_GH_TOKEN=<token>
# The token is passed to git only through a temporary helper that is deleted afterwards; it is never saved in .git.
set -e
cd "$(dirname "$0")"

command -v git >/dev/null || pkg install -y git

# Preflight: make sure every required file is present before anything is pushed.
for f in package.json package-lock.json index.html vite.config.ts src/main.tsx admin/package.json admin/index.html admin/src/main.tsx .github/workflows/deploy-pages.yml; do
  if [ ! -e "$f" ]; then
    echo "ERROR: required file is missing: $f"
    echo "Unzip User_and_Admin_Plan_Update.zip again and run this script from inside the BANA_SITE folder."
    exit 1
  fi
done
if command -v node >/dev/null 2>&1; then
  node scripts/verify-export.mjs >/tmp/bana-preflight.txt 2>&1 || { cat /tmp/bana-preflight.txt; echo "ERROR: preflight check failed (see above). Nothing was pushed."; exit 1; }
  echo "Preflight OK: all required files are present and no secret files were found."
fi

TOKEN="${BANA_GH_TOKEN:-}"
GH_USER="${BANA_GH_USER:-}"

# Git identity (first time only)
if [ -z "$(git config --global user.name || true)" ]; then
  if [ -n "$GH_USER" ]; then git config --global user.name "$GH_USER"; else read -r -p "Your name for git commits: " GN; git config --global user.name "$GN"; fi
fi
if [ -z "$(git config --global user.email || true)" ]; then
  if [ -n "$GH_USER" ]; then git config --global user.email "$GH_USER@users.noreply.github.com"; else read -r -p "Your email for git commits: " GE; git config --global user.email "$GE"; fi
fi

if [ ! -d .git ]; then
  git init -b main
fi

if [ -n "${BANA_REPO_URL:-}" ]; then
  if git remote get-url origin >/dev/null 2>&1; then git remote set-url origin "$BANA_REPO_URL"; else git remote add origin "$BANA_REPO_URL"; fi
elif ! git remote get-url origin >/dev/null 2>&1; then
  echo "GitHub repository URL (example: https://github.com/movilover/Bana.git):"
  read -r URL
  git remote add origin "$URL"
fi

if [ -n "$TOKEN" ] && command -v node >/dev/null 2>&1; then
  node scripts/github-deploy-helper.mjs check-token || exit 1
  node scripts/github-deploy-helper.mjs ensure-pages || true
fi

git add -A
git commit -m "Deploy BANA user site + admin" || echo "(nothing new to commit)"
git branch -M main

# Token mode: git asks a temporary helper for the credentials (nothing is stored in the repository or its URL).
ASKPASS=""
if [ -n "$TOKEN" ] && [ -n "$GH_USER" ]; then
  ASKPASS="$(mktemp)"
  printf '#!%s\ncase "$1" in\n*sername*) printf %%s "$BANA_GH_USER";;\n*) printf %%s "$BANA_GH_TOKEN";;\nesac\n' "$(command -v sh)" > "$ASKPASS"
  chmod 700 "$ASKPASS"
  trap 'rm -f "$ASKPASS"' EXIT
  export GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0
fi

echo
echo "Pushing to $(git remote get-url origin)"
[ -z "$ASKPASS" ] && echo "When asked for a password, paste your GitHub Personal Access Token (not your account password)."
if ! git push -u origin main; then
  echo
  unset GIT_TERMINAL_PROMPT
  read -r -p "Push was rejected (the repo already has other history). Overwrite it with this version? [y/N] " A
  if [ "$A" = "y" ] || [ "$A" = "Y" ]; then
    git push -u origin main --force
  else
    echo "Cancelled. Nothing was overwritten."; exit 1
  fi
fi

echo
if [ -n "$TOKEN" ] && command -v node >/dev/null 2>&1; then
  node scripts/github-deploy-helper.mjs wait || true
else
  echo "Done. Next: GitHub > Settings > Pages > Source = GitHub Actions, then watch the Actions tab (3-5 minutes)."
fi
if [ -n "$TOKEN" ]; then
  echo
  echo "REMINDER: delete the token now: GitHub > Settings > Developer settings > Personal access tokens."
fi
