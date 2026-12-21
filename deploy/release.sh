#!/usr/bin/env bash
set -euo pipefail

# Reusable zero-compile release & deploy pipeline for tekaopu.duckdns.org (2vCPU/2GB)
# Usage: ./deploy/release.sh "feat: describe your change"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

MSG="${1:-chore: release $(date '+%Y-%m-%d %H:%M')}"
SSH_HOST="${SSH_HOST:-tekaopu}"
SITE_URL="${SITE_URL:-https://tekaopu.duckdns.org}"

echo "========================================"
echo "  0/5 Checking README.md maintenance"
echo "========================================"
CHANGED_FILES=$(git status --porcelain | awk '{print $2}' || true)
if echo "${CHANGED_FILES}" | grep -qE '^(backend/|frontend/|deploy/|Makefile)' && ! echo "${CHANGED_FILES}" | grep -qx 'README.md'; then
  echo "ℹ️  Reminder: code/deploy files changed without updating README.md (skipping if no doc impact)."
else
  echo "✓ README.md check OK"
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
ssh -o BatchMode=yes -o ConnectTimeout=10 "${SSH_HOST}" "/opt/AI-Web/update.sh"

echo ""
echo "========================================"
echo "  5/5 Live HTTPS smoke verification"
echo "========================================"
HOME_STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "${SITE_URL}/")
HEALTH_JSON=$(curl -fsS --max-time 10 "${SITE_URL}/api/health")
BOOT_OK=$(curl -fsS --max-time 10 "${SITE_URL}/api/bootstrap" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.site.brand + ' | funds ' + d.summary.purchasableCount + '/' + d.summary.totalFunds + ' | notes ' + d.notes.length);")

echo "HTTPS /          -> ${HOME_STATUS}"
echo "HTTPS /api/health -> ${HEALTH_JSON}"
echo "HTTPS /api/boot   -> ${BOOT_OK}"

if [[ "${HOME_STATUS}" != "200" ]]; then
  echo "ERROR: Homepage returned HTTP ${HOME_STATUS}"
  exit 1
fi

echo ""
echo "✅ Release & production verification succeeded: ${SITE_URL}"
