# Backend & Data Standards (Go + SQLite + 2C2G Guardrails)

## 1. Domain Structure & Wiring

- Each business domain lives in `backend/internal/<domain>/` with clear separation between upstream clients, pure calculations/transforms, persistence, and service orchestration.
- HTTP transport stays thin in `backend/internal/api/<domain>_handler.go`: parse/validate input, invoke service, serialize response.
- Every background poller or goroutine started in `cmd/server/main.go` MUST accept `ctx context.Context` and exit cleanly on shutdown.

## 2. 2vCPU / 2GB Server & External Upstream Guardrails

- **Zero-CGO always**: Backend MUST build with `CGO_ENABLED=0` for Linux x86_64 cross-compilation; never add CGO dependencies.
- **Bounded upstream I/O**:
  - Every outbound HTTP request MUST set an explicit timeout (typically 8–15s) and honor `context.Context`.
  - Cap concurrency (e.g., `golang.org/x/sync/errgroup` with `SetLimit` or semaphore channels) and bound response body sizes (`io.LimitReader`) to prevent memory spikes.
  - Never run long-running or bulk upstream refreshes synchronously inside public read endpoints; serve from SQLite/memory cache and refresh asynchronously or via rate-limited/cooldown triggers.
- **Graceful fallback**: Upstream failures or malformed responses must log clearly and fall back to the last known good snapshot instead of wiping valid cached data or returning 500s when stale data exists.

## 3. SQLite Single-Writer Discipline

- Maintain WAL mode with `MaxOpenConns(1)` in `internal/db/sqlite.go`.
- Keep SQLite write transactions short and strictly local—**never** hold a DB transaction or write lock while performing external HTTP requests.
- All schema migrations MUST be idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, guarded `ALTER TABLE`) and non-destructive to live production data.
- Bound table growth for logs/caches (retention pruning, TTL cleanup, or bounded queries with `LIMIT`).

## 4. API Contracts, Caching & Security

- **Authentication & CSRF/Origin**:
  - Every admin route (`/api/admin/*`) and mutating management endpoint MUST use `s.requireAdmin`.
  - Any new mutating route prefix (`POST`/`PUT`/`PATCH`/`DELETE`) MUST be covered by `needsOriginCheck` in `internal/api/router.go`.
- **Zero private-data leakage**: Public API payloads must explicitly project safe public DTOs—never expose admin `note` fields, subscriber emails, unsubscribe tokens, raw visitor IPs, session secrets, `.env` values, or host filesystem paths.
- **Request validation & caching**:
  - Decode JSON bodies with `decodeJSONBody(w, r, &dst, maxBytes)` to enforce payload size limits.
  - Use `writeCachedJSON` (weak ETag + `304 Not Modified`) for cacheable public `GET`/`HEAD` endpoints, and register both `GET` and `HEAD` via the `read` helper in `router.go`.
- **Chinese error messages**: User-facing `error` strings returned by handlers (`writeJSON`) MUST be clear, friendly Simplified Chinese—never leak raw Go/SQL/upstream English error internals directly to visitors.
