# Architecture, New Feature Checklist & Collaboration Workflow

## 1. Repository Layout & Domain Boundaries

- **Backend (`backend/`)**:
  - Business domains live under `backend/internal/<domain>/` (service, upstream client, calculations, unit tests).
  - HTTP handlers live in `backend/internal/api/<domain>_handler.go` and register routes in `backend/internal/api/router.go`.
  - Wiring & lifecycle (background pollers, graceful shutdown) happen in `backend/cmd/server/main.go`.
- **Frontend (`frontend/src/`)**:
  - Route-level pages live in `pages/<Domain>Page.tsx`.
  - Domain components & domain styles live in `components/<domain>/` (with `<domain>.css` alongside components when needed).
  - New domain API clients & types live in `lib/<domain>Api.ts` (and optional `lib/<domain>Types.ts`) rather than growing `lib/api.ts`.
  - Admin management panels live in `components/admin/<Domain>Panel.tsx` and mount into `AdminSidebar.tsx` & `AdminPage.tsx`.

## 2. Standard Package for Every New Business Domain (全套标配)

Whenever adding a new user-facing domain—especially one with external data fetching or SQLite persistence—deliver the complete vertical slice:

1. **Backend domain + handler**: `internal/<domain>/` + `internal/api/<domain>_handler.go` + idempotent SQLite schema + graceful shutdown via `ctx`.
2. **Admin management panel**: `/api/admin/<domain>*` protected by `requireAdmin`, plus corresponding `components/admin/<Domain>Panel.tsx` for inspecting status/health, triggering manual sync, or clearing/resetting cache.
3. **Navigation, route plumbing & global touchpoints**: register lazy-loaded route in `App.tsx` (using `lazyWithRetry`), add `resolveDocumentTitle`, add intent prefetch in `lib/routePrefetch.ts`, expose navigation entry in `Navbar.tsx` (or appropriate hub like `LabPage`), and—for any new top-level public route—sync `SitePet` route greetings (`components/pet/petEngine.ts` + `tests/pet.test.mjs`) and `GeekTerminal` `open` route map (`components/terminal/commands.ts` + `tests/lab.test.mjs`).
4. **Tests & prod smoke check**: unit tests for core backend & frontend pure logic + read-only smoke assertion in `deploy/verify-prod.mjs`.

## 3. Dependency Discipline (严控外挂依赖)

- **Ask before adding dependencies**: Never add a new runtime npm package (`frontend/package.json` `dependencies`) or Go module (`backend/go.mod`) without first explaining why standard libraries / lightweight hand-written code aren't enough, estimating bundle/memory impact, and getting explicit user approval.
- Prefer zero-dependency Canvas/SVG primitives, Tailwind utilities, and Go standard library over heavy chart/UI/state frameworks.

## 4. Legacy Code Evolution (新老划断，渐进演进)

- New files and newly added features MUST follow these rules strictly.
- Existing large files (`frontend/src/index.css`, `frontend/src/lib/api.ts`, `backend/internal/db/sqlite.go`, `backend/internal/api/router.go`) must **not** absorb brand-new domains; clean them up incrementally only when touching related code, avoiding unrelated big-bang refactors.

## 5. Communication & Documentation Sync

- **Tiered alignment**:
  - Small fixes, UI polish, and bounded bug fixes: implement directly and verify.
  - Brand-new business domains, major architecture changes, or major visual layout overhauls: present a concise plan (scope, data flow, UI layout, admin panel) and align with the user before coding.
- **Documentation sync**:
  - `backend/internal/changelog/entries.json`: **mandatory** on every production release (strictly sanitized visitor-facing Chinese).
  - `README.md`: update only when adding major modules (`backend/internal/<mod>/`), new environment variables, or changing dev/build/deploy commands (`deploy/release.sh` checks module & env completeness).
  - `content/notes/` and `content/projects/`: do **not** auto-generate or rewrite unless explicitly requested by the user.
