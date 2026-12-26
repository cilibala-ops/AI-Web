#!/usr/bin/env bash
set -euo pipefail

# Zero-compile atomic hot-update for /opt/observatory on 2vCPU/2GB Linux server.
# Preserves /opt/observatory/data/, /opt/observatory/content/, /opt/observatory/.env,
# and keeps 7 days of hashed frontend assets so active tabs never 404 during rollouts.

BUNDLE_DIR="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
INSTALL_DIR="${INSTALL_DIR:-/opt/observatory}"

if [[ ! -f "${BUNDLE_DIR}/observatory-server" || ! -f "${BUNDLE_DIR}/frontend/index.html" ]]; then
  echo "Error: invalid release bundle in ${BUNDLE_DIR}" >&2
  exit 1
fi

mkdir -p "${INSTALL_DIR}/frontend/assets" "${INSTALL_DIR}/deploy"

# 1. Stage new hashed assets first, prune >7d expired chunks, then atomically swap top-level HTML/files
find "${INSTALL_DIR}/frontend/assets" -type f -mtime +7 -delete
if [[ -d "${BUNDLE_DIR}/frontend/assets" ]]; then
  cp -f "${BUNDLE_DIR}/frontend/assets/"* "${INSTALL_DIR}/frontend/assets/"
fi
while IFS= read -r -d '' file; do
  base="$(basename "${file}")"
  cp -f "${file}" "${INSTALL_DIR}/frontend/.${base}.tmp.$$"
  mv -f "${INSTALL_DIR}/frontend/.${base}.tmp.$$" "${INSTALL_DIR}/frontend/${base}"
done < <(find "${BUNDLE_DIR}/frontend" -maxdepth 1 -type f -print0)

# 2. Atomically replace binary via rename(2) to avoid ETXTBSY on running executable
cp -f "${BUNDLE_DIR}/observatory-server" "${INSTALL_DIR}/observatory-server.new.$$"
chmod 755 "${INSTALL_DIR}/observatory-server.new.$$"
mv -f "${INSTALL_DIR}/observatory-server.new.$$" "${INSTALL_DIR}/observatory-server"

# 3. Sync deploy templates & systemd unit, then restart and verify local health
cp -f "${BUNDLE_DIR}/deploy/"* "${INSTALL_DIR}/deploy/"
chmod +x "${INSTALL_DIR}/deploy/"*.sh 2>/dev/null || true
cp -f "${INSTALL_DIR}/deploy/observatory.service" /etc/systemd/system/observatory.service

systemctl daemon-reload
systemctl restart observatory

for _ in {1..16}; do
  if curl -fsS --max-time 2 http://127.0.0.1:8080/api/health 2>/dev/null; then
    echo ""
    echo "Updated binary & frontend atomically (preserved data/, content/, .env & 7d assets)!"
    exit 0
  fi
  sleep 0.5
done

echo "Error: observatory health check failed after restart" >&2
systemctl status observatory --no-pager >&2 || true
exit 1
