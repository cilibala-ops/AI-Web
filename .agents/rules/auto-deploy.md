# Auto-Deploy After Verified Changes

- In this workspace (`/Users/yellven/AI-Web`), once a requested code, UI, or configuration change is implemented and passes all local verification checks (`make test`, builds, etc.), **do NOT stop to ask the user whether to publish/deploy**.
- **Mandatory Sanitized Changelog Entry Before Every Release**: Before running `make deploy`, ALWAYS append the current update to `backend/internal/changelog/entries.json` (with a unique `id`, `date`, increasing `sortOrder`, `level` in `milestone` / `major` / `minor`, concise Chinese `title` / `summary` / `details` / `tags`, and backfill the previous entry's `commitRef` if it was empty). **Strictly sanitize all changelog text**: NEVER include API endpoint paths (e.g. `/api/...`), hidden admin routes (e.g. `/admin`), CSS class names, code file names, secrets, tokens, passwords, server IPs, SSH aliases/hosts, personal or subscriber emails, `.env` values, or private host paths — always describe changes in clean, visitor-friendly product language. This ensures every release automatically appears on the changelog after server startup (`deploy/release.sh` enforces this gate whenever `backend/` or `frontend/` changes).
- Automatically proceed through the `deploy-release` skill workflow (update `backend/internal/changelog/entries.json` -> `README.md` check/update when docs are affected -> `make deploy MSG="..."` -> live HTTPS verification) and report the live result in the final reply.
- Skip auto-deploy only when:
  1. The user explicitly asks not to deploy yet (e.g., "先别发布", "只改本地", "先看看效果").
  2. The request is a pure question, code review, or planning discussion with no code changes.
  3. Verification fails or a destructive/risky server-level operation requires explicit confirmation.
