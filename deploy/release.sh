#!/usr/bin/env bash
set -euo pipefail

# Reusable zero-compile release & deploy pipeline for kaopu.yellven.top (2vCPU/2GB)
# Usage: ./deploy/release.sh "feat: describe your change"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

MSG="${1:-chore: release $(date '+%Y-%m-%d %H:%M')}"
SSH_HOST="${SSH_HOST:-tekaopu}"
SITE_URL="${SITE_URL:-https://kaopu.yellven.top}"

echo "========================================"
echo "  0/5 Checking README.md & changelog maintenance"
echo "========================================"
CHANGED_FILES=$(git status --porcelain | awk '{print $2}' || true)
if echo "${CHANGED_FILES}" | grep -qE '^(backend/|frontend/|deploy/|Makefile)' && ! echo "${CHANGED_FILES}" | grep -qx 'README.md'; then
  echo "ℹ️  Reminder: code/deploy files changed without updating README.md (skipping if no doc impact)."
else
  echo "✓ README.md check OK"
fi
if echo "${CHANGED_FILES}" | grep -qE '^(backend/|frontend/)' && ! echo "${CHANGED_FILES}" | grep -qx 'backend/internal/changelog/entries.json'; then
  if [[ "${SKIP_CHANGELOG_CHECK:-0}" == "1" ]]; then
    echo "⚠️  Skipping changelog check (SKIP_CHANGELOG_CHECK=1)"
  else
    echo "❌ Release blocked: backend/ or frontend/ changed without updating backend/internal/changelog/entries.json"
    echo "   Please append this release to backend/internal/changelog/entries.json (level: milestone | major | minor) before deploying."
    echo "   (Override only when truly not needed: SKIP_CHANGELOG_CHECK=1 make deploy MSG=\"...\")"
    exit 1
  fi
else
  echo "✓ Changelog entries.json check OK"
fi

echo ""
echo "========================================"
echo "  1/5 Running Go & TypeScript checks"
echo "========================================"
make test

echo ""
echo "========================================"
echo "  2/5 Building frontend & Linux binary"
echo "========================================"
make build-linux

echo ""
echo "========================================"
echo "  3/5 Committing & pushing to GitHub"
echo "========================================"
rm -f .git/index.lock
git add -A
if git diff --cached --quiet; then
  echo "No new changes to commit; pushing current HEAD if needed..."
else
  git commit -m "${MSG}"
fi
git push origin main

echo ""
echo "========================================"
echo "  4/5 Updating server via Git (zero-compile)"
echo "========================================"
PRE_DEPLOY_TOTAL_FUNDS=$(curl -fsS --max-time 8 "${SITE_URL}/api/funds" 2>/dev/null | node -e "try{const d=JSON.parse(require('fs').readFileSync(0,'utf8')); if(Number.isFinite(d?.summary?.totalFunds)) console.log(d.summary.totalFunds);}catch{}" || true)
ssh -o BatchMode=yes -o ConnectTimeout=10 "${SSH_HOST}" "/opt/AI-Web/update.sh"

echo ""
echo "========================================"
echo "  5/5 Live HTTPS smoke & invariant verification"
echo "========================================"
SITE_URL="${SITE_URL}" PRE_DEPLOY_TOTAL_FUNDS="${PRE_DEPLOY_TOTAL_FUNDS}" node "${ROOT_DIR}/deploy/verify-prod.mjs"

echo ""
echo "✅ Release & production verification succeeded: ${SITE_URL}"
