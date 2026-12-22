# Auto-Deploy After Verified Changes

- In this workspace (`/Users/yellven/AI-Web`), once a requested code, UI, or configuration change is implemented and passes all local verification checks (`make test`, builds, etc.), **do NOT stop to ask the user whether to publish/deploy**.
- Automatically proceed through the `deploy-release` skill workflow (`README.md` check/update when docs are affected -> `make deploy MSG="..."` -> live HTTPS verification) and report the live result in the final reply.
- Skip auto-deploy only when:
  1. The user explicitly asks not to deploy yet (e.g., "先别发布", "只改本地", "先看看效果").
  2. The request is a pure question, code review, or planning discussion with no code changes.
  3. Verification fails or a destructive/risky server-level operation requires explicit confirmation.
