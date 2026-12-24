#!/usr/bin/env bash
set -euo pipefail

# Zero-compile installer for 2vCPU/2GB Linux servers.
# Expects to be run from the directory containing observatory-server, frontend/, content/, deploy/.

INSTALL_DIR="${INSTALL_DIR:-/opt/observatory}"
ADMIN_SECRET="${ADMIN_SECRET:-}"
SERVER_PORT="${SERVER_PORT:-80}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [[ ! -f "${SRC_DIR}/observatory-server" ]]; then
  echo "Error: observatory-server not found in ${SRC_DIR}"
  exit 1
fi

echo "==> Installing Aether Observatory (prebuilt binary + static frontend) to ${INSTALL_DIR}"
mkdir -p "${INSTALL_DIR}/data" "${INSTALL_DIR}/frontend" "${INSTALL_DIR}/content" "${INSTALL_DIR}/deploy"

# Preserve existing SQLite DB; replace binary, frontend, deploy configs, and seed content if missing
cp -f "${SRC_DIR}/observatory-server" "${INSTALL_DIR}/observatory-server"
chmod +x "${INSTALL_DIR}/observatory-server"

rm -rf "${INSTALL_DIR}/frontend"/*
cp -R "${SRC_DIR}/frontend"/* "${INSTALL_DIR}/frontend/"
if [[ ! -e "${INSTALL_DIR}/content/site.json" ]]; then
  cp -Rn "${SRC_DIR}/content/." "${INSTALL_DIR}/content/"
fi
cp -R "${SRC_DIR}/deploy"/* "${INSTALL_DIR}/deploy/"

# Configure systemd service
SERVICE_FILE="/etc/systemd/system/observatory.service"
cp -f "${INSTALL_DIR}/deploy/observatory.service" "${SERVICE_FILE}"
if [[ -n "${ADMIN_SECRET}" ]]; then
  # Keep credentials out of the world-readable unit and leave the site's .env intact.
  if [[ "$ADMIN_SECRET" =~ ^[[:space:]]*$ || "$ADMIN_SECRET" == *$'\n'* || "$ADMIN_SECRET" == *$'\r'* ]]; then
    echo "Invalid ADMIN_SECRET" >&2
    exit 1
  fi
  (
    umask 077
    mkdir -p /etc/observatory
    tmp=$(mktemp /etc/observatory/admin.env.XXXXXX)
    trap 'rm -f "$tmp"' EXIT
    escaped=${ADMIN_SECRET//\\/\\\\}
    escaped=${escaped//\"/\\\"}
    printf 'ADMIN_SECRET="%s"\n' "$escaped" > "$tmp"
    mv -f "$tmp" /etc/observatory/admin.env
  )
fi

systemctl daemon-reload
systemctl enable observatory
systemctl restart observatory

echo "==> Waiting for Go backend health check..."
sleep 2
curl -fsS http://127.0.0.1:8080/api/health && echo ""

# Configure Nginx if installed
if command -v nginx >/dev/null 2>&1; then
  NGINX_CONF="${INSTALL_DIR}/deploy/nginx.conf"
  if [[ "${SERVER_PORT}" != "80" ]]; then
    sed -i "s|listen 80;|listen ${SERVER_PORT};|g" "${NGINX_CONF}"
  fi

  for conf in /etc/nginx/sites-available/observatory /etc/nginx/conf.d/observatory.conf; do
    if [[ -f "$conf" ]] && grep -q 'ssl_certificate' "$conf"; then
      echo "==> Preserving existing TLS configuration in $conf. Review ${NGINX_CONF} for updates."
      echo "==> Deployment complete!"
      exit 0
    fi
  done

  if [[ -d /etc/nginx/sites-available && -d /etc/nginx/sites-enabled ]]; then
    cp -f "${NGINX_CONF}" /etc/nginx/sites-available/observatory
    ln -sf /etc/nginx/sites-available/observatory /etc/nginx/sites-enabled/observatory
    rm -f /etc/nginx/sites-enabled/default || true
  elif [[ -d /etc/nginx/conf.d ]]; then
    cp -f "${NGINX_CONF}" /etc/nginx/conf.d/observatory.conf
    rm -f /etc/nginx/conf.d/default.conf || true
  fi

  nginx -t && systemctl enable nginx && systemctl restart nginx
  echo "==> Nginx configured and restarted on port ${SERVER_PORT}"
else
  echo "Note: nginx not installed yet. Go backend is running on 127.0.0.1:8080."
fi

echo "==> Deployment complete!"
