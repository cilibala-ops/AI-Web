---
name: deploy-release
description: >-
  Standard test, local Linux cross-compile, GitHub push, zero-compile server hot-update,
  and live HTTPS smoke verification workflow for this personal website (kaopu.yellven.top).
  Trigger automatically after completing and verifying any code/UI/feature change in this repo
  (unless the user explicitly asks not to deploy), or whenever the user asks to release, deploy,
  publish, or ship changes to production.
---

# Production Release & Zero-Compile Deploy Workflow

> **Auto-Release Policy**: After completing and locally verifying any code/UI/feature change in this workspace, proceed directly to this release pipeline without stopping to ask for publish confirmation (unless the user explicitly says not to deploy yet).

This project runs on a **2vCPU / 2GB Linux x86_64 server** (`ssh tekaopu`, domain `https://kaopu.yellven.top`) using:
- Static React + Vite frontend hosted by Nginx (HTTP/2 + Let's Encrypt HTTPS)
- Zero-CGO Go + pure-Go SQLite standalone binary (`observatory-server`) managed by `systemd`
- Private GitHub repo (`cilibala-ops/AI-Web`) pulled on the server via a read-only Deploy Key

## Hard Rules (Never Violate)
1. **ALWAYS check and maintain `README.md` before committing/deploying** — inspect `git diff` / `git status` for any new features, UI/UX changes, API endpoints, environment variables, directory changes, or workflow updates, and update `README.md` first so documentation never drifts (keep all secrets, IPs, and personal emails out of `README.md`).
2. **ALWAYS record sanitized site changes in `backend/internal/changelog/entries.json` before committing/deploying** — append a new chronological entry with a unique `id`, `date` (`YYYY-MM-DD`), increasing `sortOrder`, and appropriate `level` (`milestone` for launching any new user-facing feature or major version milestone, `major` for significant refactors / visual or performance overhauls without standalone new features, `minor` for UI polish/bug fixes), and backfill the previous entry's `commitRef` if empty. **Always sanitize changelog text**: never include API paths (`/api/...`), hidden admin paths (`/admin`), CSS selectors, internal file names, secrets, tokens, passwords, server IPs, SSH hosts/aliases, personal/subscriber emails, `.env` values, or private filesystem paths — write in clean visitor-facing product language. `deploy/release.sh` enforces this check whenever `backend/` or `frontend/` changes (override only for non-user-facing hotfixes via `SKIP_CHANGELOG_CHECK=1`).
3. **NEVER compile Go or Node/Vite on the 2vCPU/2GB server** — always cross-compile locally on macOS via `make build-linux`.
4. **NEVER overwrite `/opt/observatory/data/`, `/opt/observatory/content/`, or `/opt/observatory/.env`** on the server during code deploys — online edits made in `/admin` and SQLite limit-change logs live there.
5. **NEVER hardcode or echo SSH passwords, Google OAuth secrets, or `.env` contents** in commands, commits, or replies. Use the passwordless SSH alias `tekaopu` (`~/.ssh/tekaopu_ed25519`).

## Standard Release Procedure

1. **Maintain `README.md` & changelog first**: Review pending changes (`git status` / `git diff --stat`), update [README.md](file:///Users/yellven/AI-Web/README.md) when features/architecture/commands changed, and append the release record to [entries.json](file:///Users/yellven/AI-Web/backend/internal/changelog/entries.json) (`milestone` / `major` / `minor`).
2. **Run the unified release pipeline** from `/Users/yellven/AI-Web`:

```bash
make deploy MSG="<concise English or Chinese commit message>"
```

`make deploy` executes [deploy/release.sh](file:///Users/yellven/AI-Web/deploy/release.sh), which performs 5 strict stages:
1. **Verify**: `cd backend && go vet ./... && go test -v ./...` and `cd frontend && npx tsc --noEmit`
2. **Cross-Compile Locally**: builds `frontend/dist` and `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w"` into `release/`
3. **Sync GitHub**: commits source + prebuilt `release/` bundle and pushes to `origin/main`
4. **Zero-Compile Server Update**: runs `ssh tekaopu "/opt/AI-Web/update.sh"` (pulls `origin/main`, swaps `observatory-server` & `frontend/`, restarts `observatory`, preserves `data/`, `content/`, `.env`)
5. **Live HTTPS Smoke Check**: verifies HTTP 200 on `https://kaopu.yellven.top/`, `/api/health`, and `/api/bootstrap`

## Quick Diagnostics (When Needed)
- Public smoke check only: `make verify-prod`
- Server backend logs: `ssh tekaopu "journalctl -u observatory -n 50 --no-pager"`
- Server memory check: `ssh tekaopu "free -m && ps -o pid,rss,comm -C observatory-server -C nginx"`
- Backup SQLite DB (WAL-safe): `ssh tekaopu "sqlite3 /opt/observatory/data/observatory.db \".backup '/opt/observatory/data/backup-\$(date +%F).db'\""`
