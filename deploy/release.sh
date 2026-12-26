#!/usr/bin/env bash
set -euo pipefail

# Reusable zero-compile release & deploy pipeline for kaopu.yellven.top (2vCPU/2GB)
# - Source-only Git history (release/ binary bundle is git-ignored and streamed over SSH)
# - Usage: ./deploy/release.sh "feat: describe your change"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

MSG="${1:-chore: release $(date '+%Y-%m-%d %H:%M')}"
SSH_HOST="${SSH_HOST:-tekaopu}"
SITE_URL="${SITE_URL:-https://kaopu.yellven.top}"

echo "========================================"
echo "  0/5 Checking working tree, README.md & changelog"
echo "========================================"
STATUS_LINES=$(git status --porcelain || true)
if [[ "${ALLOW_UNTRACKED:-0}" != "1" && -n "${STATUS_LINES}" ]]; then
  STRAY_FILES=()
  while IFS= read -r line; do
    [[ -z "${line}" ]] && continue
    code="${line:0:2}"
    file="${line:3}"
    if [[ "${code}" == "??" ]]; then
      if [[ ! "${file}" =~ ^(backend/|frontend/|deploy/|content/|\.agents/) ]] || [[ "${file}" =~ (\.gocache|\.test$|\.bak$|\.tmp$|\.env) ]]; then
        STRAY_FILES+=("${file}")
      fi
    fi
  done <<< "${STATUS_LINES}"
  if [[ ${#STRAY_FILES[@]} -gt 0 ]]; then
    echo "❌ Release blocked: unexpected untracked files in workspace: ${STRAY_FILES[*]}"
    echo "   Clean them up first (or set ALLOW_UNTRACKED=1 if intentional) so stray files never enter Git."
    exit 1
  fi
fi

CHANGED_FILES=$(awk '{print $NF}' <<< "${STATUS_LINES}" || true)
if [[ -n "${CHANGED_FILES}" ]]; then
  echo "Pending files ($(wc -l <<< "${CHANGED_FILES}" | tr -d ' ')):"
  sed 's/^/  - /' <<< "${CHANGED_FILES}" | head -n 25
fi

MISSING_README_ITEMS=()
TREE_BLOCK=$(awk '/^## 目录结构/{flag=1;next}/^---/{if(flag)exit}flag' README.md)
ENV_BLOCK=$(awk '/^## 环境变量配置/{flag=1;next}/^---/{if(flag)exit}flag' README.md)

for dir in backend/internal/*/; do
  mod="$(basename "${dir}")"
  if ! grep -qE "── ${mod}/" <<< "${TREE_BLOCK}"; then
    MISSING_README_ITEMS+=("backend/internal/${mod}/")
  fi
done
while IFS= read -r env_var; do
  [[ -z "${env_var}" ]] && continue
  if ! grep -q "\`${env_var}\`" <<< "${ENV_BLOCK}"; then
    MISSING_README_ITEMS+=("env:${env_var}")
  fi
done < <(grep -rhoE '(os\.Getenv|envOrDefault)\("[A-Z0-9_]+"' backend/cmd backend/internal | sed -E 's/.*"([A-Z0-9_]+)"/\1/' | sort -u)

if [[ ${#MISSING_README_ITEMS[@]} -gt 0 ]]; then
  if [[ "${SKIP_README_CHECK:-0}" == "1" ]]; then
    echo "⚠️  Skipping README.md completeness check (SKIP_README_CHECK=1): ${MISSING_README_ITEMS[*]}"
  else
    echo "❌ Release blocked: README.md (目录结构 / 环境变量表) is missing: ${MISSING_README_ITEMS[*]}"
    exit 1
  fi
else
  echo "✓ README.md directory & env table check OK"
fi

if echo "${CHANGED_FILES}" | grep -qE '^(backend/|frontend/)' && ! echo "${CHANGED_FILES}" | grep -qx 'backend/internal/changelog/entries.json'; then
  if [[ "${SKIP_CHANGELOG_CHECK:-0}" == "1" ]]; then
    echo "⚠️  Skipping changelog check (SKIP_CHANGELOG_CHECK=1)"
  else
    echo "❌ Release blocked: backend/ or frontend/ changed without updating backend/internal/changelog/entries.json"
    echo "   - New feature / standalone change: append a new sanitized entry (milestone | major | minor)"
    echo "   - Follow-up polish on the latest release: merge/update the latest entry in-place"
    echo "   - Pure internal refactor / test / script-only change: SKIP_CHANGELOG_CHECK=1 make deploy MSG=\"...\""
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
echo "  2/5 Building frontend & Linux binary (local ./release/)"
echo "========================================"
make build-linux

echo ""
echo "========================================"
echo "  3/5 Committing pure source & pushing to GitHub"
echo "========================================"
rm -f .git/index.lock
if [[ -n "${RELEASE_PATHS:-}" ]]; then
  # shellcheck disable=SC2086
  git add -- ${RELEASE_PATHS}
else
  git add -A
fi
if git diff --cached --quiet; then
  echo "No new source changes to commit; pushing current HEAD if needed..."
else
  git commit -m "${MSG}"
fi
git push origin main

echo ""
echo "========================================"
echo "  4/5 Streaming release bundle over SSH (zero-compile atomic swap)"
echo "========================================"
PRE_DEPLOY_TOTAL_FUNDS=$(curl -fsS --max-time 8 "${SITE_URL}/api/funds" 2>/dev/null | node -e "try{const d=JSON.parse(require('fs').readFileSync(0,'utf8')); if(Number.isFinite(d?.summary?.totalFunds)) console.log(d.summary.totalFunds);}catch{}" || true)
chmod +x "${ROOT_DIR}/deploy/update-server.sh"
COPYFILE_DISABLE=1 tar --no-xattrs -czf - -C "${ROOT_DIR}/release" observatory-server frontend deploy | \
  ssh -o BatchMode=yes -o ConnectTimeout=10 "${SSH_HOST}" '
    set -euo pipefail
    STAGE=$(mktemp -d /tmp/observatory-release.XXXXXX)
    trap "rm -rf \"${STAGE}\"" EXIT
    tar --no-same-owner -xzf - -C "${STAGE}"
    bash "${STAGE}/deploy/update-server.sh" "${STAGE}"
    if [[ -d /opt/AI-Web/.git ]]; then
      git -C /opt/AI-Web pull --ff-only origin main >/dev/null 2>&1 || true
      cp -f "${STAGE}/deploy/update-server.sh" /opt/AI-Web/update.sh
      chmod +x /opt/AI-Web/update.sh
    fi
  '

echo ""
echo "========================================"
echo "  5/5 Live HTTPS smoke & invariant verification"
echo "========================================"
SITE_URL="${SITE_URL}" PRE_DEPLOY_TOTAL_FUNDS="${PRE_DEPLOY_TOTAL_FUNDS}" node "${ROOT_DIR}/deploy/verify-prod.mjs"

echo ""
echo "✅ Release & production verification succeeded: ${SITE_URL}"
