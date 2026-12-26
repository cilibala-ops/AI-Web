# Backend & Data Standards (Go + SQLite + 2C2G Guardrails)

## 1. Domain Structure & Wiring

- Each business domain lives in `backend/internal/<domain>/` with clear separation between upstream clients, pure calculations/transforms, persistence, and service orchestration.
- HTTP transport stays thin in `backend/internal/api/<domain>_handler.go`: parse/validate input, invoke service, serialize response.
- Every background poller or goroutine started in `cmd/server/main.go` MUST accept `ctx context.Context`, return a completion channel (`<-chan struct{}`) awaited during graceful shutdown before closing SQLite, and check existing SQLite snapshot freshness on startup (deferring the first poll when data is still fresh to avoid deploy-restart request storms).

## 2. 2vCPU / 2GB Server & External Upstream Guardrails

- **Zero-CGO always**: Backend MUST build with `CGO_ENABLED=0` for Linux x86_64 cross-compilation; never add CGO dependencies.
- **Bounded upstream I/O**:
  - Every outbound HTTP request MUST set an explicit timeout (typically 8–15s) and honor `context.Context` (including context-aware retry sleeps).
  - Cap concurrency (e.g., `golang.org/x/sync/errgroup` with `SetLimit` or semaphore channels) and bound response body sizes (`io.LimitReader`) to prevent memory spikes; prefer `json.Decoder` streaming over full-slice regex/unmarshal on multi-megabyte catalogs.
  - Never run long-running or bulk upstream refreshes synchronously inside public read endpoints; serve from SQLite/memory cache and refresh asynchronously or via rate-limited/cooldown triggers.
- **`singleflight` & short-budget isolation**:
  - Always check per-IP rate limits **before/outside** `singleflight.Do` so a rate-limited IP never causes concurrent innocent visitors to receive `429`.
  - Isolate `singleflight` keys between short-budget interactive refreshes (e.g., `#live`) and long scheduled/admin syncs, and run shared `Do` work under `context.WithoutCancel(ctx)` with an explicit timeout so one disconnected tab cannot abort peers.
  - **Graceful fallback**: Upstream failures, malformed responses, or short-budget live timeouts must log clearly and preserve the last known good snapshot—**never** overwrite an existing healthy persisted snapshot (`status = 'ok'`) to `'error'`.
- **128MB memory & zero-STW runtime discipline**:
  - Never call `runtime.ReadMemStats` on periodic or request paths (triggers global STW pauses); read runtime memory lock-free via `runtime/metrics.Read` (`sysmon.RuntimeMemory`).
  - Every in-memory map keyed by IP, search query, or session MUST enforce a hard capacity cap (using `internal/cache.LRU` or bounded eviction) and apply negative-lookup cooldowns for failed upstream/GeoIP resolutions.

## 3. SQLite Single-Writer Discipline

- Maintain WAL mode with `MaxOpenConns(1)` in `internal/db/sqlite.go`.
- **Zero read-path DB writes**: Public `GET` / cache-hit paths MUST be 100% read-only—never execute `UPDATE rowid / last_accessed` on cache hits (track recency in memory via `internal/cache.LRU` and prune overflow rows on write).
- **Single-transaction batching**: Keep SQLite write transactions short and strictly local—**never** hold a DB transaction or write lock during external HTTP requests. Batch multi-item sync results into **one single short transaction** after all network I/O completes, followed by **one** post-commit snapshot invalidation. Avoid uncached full-table `GROUP BY` scans on hot endpoints.
- All schema migrations MUST be idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `DROP INDEX IF EXISTS` for retired redundant indexes, guarded `ALTER TABLE`) and non-destructive to live production data.
- Bound table growth for logs/caches (retention pruning, TTL cleanup, or bounded queries with `LIMIT`).

## 4. API Contracts, Caching & Security

- **Authentication, brute-force protection & CSRF/Origin**:
  - Every admin route (`/api/admin/*`) and mutating management endpoint MUST use `s.requireAdmin`, and secret verification endpoints/headers MUST enforce per-IP failed-attempt rate limiting.
  - Any new mutating route prefix (`POST`/`PUT`/`PATCH`/`DELETE`, including metrics and auth verify) MUST be covered by `needsOriginCheck` in `internal/api/router.go`.
- **Zero private-data leakage & safe SQL search**: Public API payloads must explicitly project safe public DTOs (cloning mutable slices/pointers before returning from shared caches)—never expose admin `note` fields, subscriber emails, unsubscribe tokens, raw visitor IPs, session secrets, `.env` values, or host filesystem paths. Escape `%` and `_` (`ESCAPE '\'`) in user-supplied SQL `LIKE` filters.
- **Request validation & pre-encoded snapshot caching**:
  - Decode JSON bodies with `decodeJSONBody(w, r, &dst, maxBytes)` to enforce payload size limits.
  - Fixed-route hot public read endpoints should wire into `internal/api/snapshot_cache.go` (`snapshotVersion` + domain `Revision()`, bumped on every mutation/sync) for `O(1)` pre-encoded JSON + pre-compressed Gzip + weak ETag `304` responses.
  - Dynamic query-param public read endpoints use `writeCachedJSON` + `Cache-Control: no-cache` (registered for both `GET` and `HEAD` via the `read` helper in `router.go`); `/api/admin/*` and `/api/auth/*` enforce `Cache-Control: no-store`.
- **Chinese error messages**: User-facing `error` strings returned by handlers (`writeJSON` / `writeFailure`) MUST be clear, friendly Simplified Chinese—never leak raw Go/SQL/upstream English error internals directly to visitors.
