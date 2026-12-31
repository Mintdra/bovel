# Phase 0 Research: App Startup and Gutenberg Search & Import (M0–M1)

All technical unknowns from the Technical Context are resolved below. No `NEEDS CLARIFICATION`
items remain.

## R1. Repository & runtime stack

- **Decision**: Node.js 22 LTS; TypeScript strict mode in both `web/` and `api/`; Fastify 5 for
  the API; Next.js 16.4.3 / React 19.3.0 / Tailwind 4 for the web app; PostgreSQL 17
  (`postgres:17-alpine`); Docker Compose at repo root with services `web`, `api`, `db`.
- **Rationale**: Fixed by `decision.md`; Node 22 satisfies Fastify 5 and Next 16 requirements and
  provides global `fetch` and `AbortSignal.timeout`.
- **Alternatives considered**: Express (slower JSON serialization, weaker schema/type story),
  Python/FastAPI (not chosen in `decision.md`), ORM (Prisma/Drizzle) rejected to keep SQL and
  migrations transparent for learning.

## R2. API structure & testability

- **Decision**: `buildApp(deps)` factory returns a configured Fastify instance; `server.ts` is a
  thin entrypoint that runs migrations, kicks off initial catalog load, and listens on
  `0.0.0.0:3001` inside the container (not published to the host). Routes validate requests with
  Zod schemas. A single `AppError` type serializes errors to
  `{ "error": { "code", "message", "details"? } }`.
- **Rationale**: `app.inject()` tests need no network port; dependency injection of the DB pool
  and mirror client lets tests run offline and deterministic.
- **Alternatives considered**: Fastify plugins with `fastify-plugin` for DI (unnecessary
  indirection), `fastify-type-provider-zod` (extra dependency; plain Zod parsing in handlers is
  enough), Express (rejected in R1).

## R3. Database migrations & seeded local user

- **Decision**: Plain SQL files in `api/migrations/NNN_name.sql` applied in name order by a small
  migration runner using a `schema_migrations` table; each migration runs in a transaction. The
  runner runs automatically before the API starts and is reusable from tests. `001_users.sql`
  creates `users` and idempotently seeds the default local user with fixed UUID
  `00000000-0000-4000-8000-000000000001` (`display_name = 'Local Reader'`, `is_default = true`).
- **Rationale**: Teaches real migration mechanics with zero framework magic; the fixed UUID
  becomes the `user_id` for books/progress now and lets M3 migrate ownership to the first
  registered account.
- **Alternatives considered**: `node-pg-migrate` or ORM migrations (extra dependency, less
  visible), running DDL ad hoc at boot (no history, not testable).

## R4. Gutenberg catalog import & search

- **Decision**:
  - Catalog source: `https://gutenberg.pglaf.org/cache/epub/feeds/pg_catalog.csv.gz` (configurable
    mirror list via `GUTENBERG_MIRROR_URLS`, default `https://gutenberg.pglaf.org`). Download with
    timeout, gunzip with `node:zlib`, parse with `csv-parse` (streaming/sync), keep only rows with
    `Type = 'Text'`.
  - Store rows in `gutenberg_catalog` (`gutenberg_id`, `title`, `authors`, `language`, `subjects`,
    `bookshelves`, `issued`) and snapshot metadata in singleton `catalog_meta` (`updated_at`,
    `book_count`).
  - Refresh is **atomic**: inside one transaction, replace `gutenberg_catalog` rows in batches
    (e.g., 1,000 parameterized multi-row inserts) and update `catalog_meta`. Any error rolls back,
    leaving the previous snapshot and `updated_at` untouched.
  - Search uses case-insensitive substring matching (`ILIKE '%' || q || '%'`) on `title` or
    `authors`, accelerated by `pg_trgm` GIN indexes; deterministic order
    `ORDER BY (title ILIKE q || '%') DESC, gutenberg_id ASC`; pagination `LIMIT 20 OFFSET`.
  - Snapshot availability: if no `catalog_meta` row (never loaded) search returns `503
    CATALOG_UNAVAILABLE`.
  - Formats: the catalog CSV has no format column; supported formats are resolved at import time
    by probing the mirror for EPUB then TXT (`cache/epub/{id}/pg{id}.epub`, `.txt`).
- **Rationale**: Local search meets the < 2 s target without per-query external calls; trigram
  indexes handle partial words and apostrophes; transactional replacement satisfies "failed
  refresh keeps old catalog searchable".
- **Alternatives considered**: Third-party Gutendex API at query time (external dependency,
  network dependency, not "mirror-only"); Postgres full-text `tsvector` (word-stem based, weaker
  for partial substrings); external search engine (overkill).

## R5. Catalog refresh concurrency

- **Decision**: One synchronous `POST /gutenberg/catalog/refresh` endpoint. An in-process guard
  (boolean held in a `try/finally`) rejects a second concurrent request with `409
  REFRESH_IN_PROGRESS` before any I/O; the HTTP request returns `200 { updatedAt, bookCount }` on
  success or `502 CATALOG_REFRESH_FAILED` on failure. `GET /gutenberg/catalog` reports
  `loaded`, `loading`, `refreshing`, `updatedAt`, `bookCount`, `lastError`. Initial load runs in
  the background at startup only when no snapshot exists; `lastError` records a failed initial
  load so the UI can offer retry.
- **Rationale**: Single API container makes an in-process mutex sufficient and easy to reason
  about; synchronous refresh gives the UI a natural pending state and deterministic tests.
- **Alternatives considered**: Async job + polling (more states to test, unnecessary for a ~5 MB
  file), Postgres advisory lock (useful only if API is scaled out; can be added later).

## R6. Mirror client & book download

- **Decision**: `MirrorClient` interface with methods `fetchCatalogCsvGz()` and
  `fetchBookFile(gutenbergId, format)`. HTTP implementation tries each URL in
  `GUTENBERG_MIRROR_URLS` in order with a timeout (`AbortSignal.timeout`, default 120 s catalog
  because the mirror download measured ~70 s from Docker / 30 s book), tries `epub` then `txt`
  for imports, and never contacts `gutenberg.org`. Tests inject a fake `MirrorClient` (fixture
  bytes or forced failures).
- **Rationale**: Satisfies no-scraping and fallback requirements, makes failure scenarios
  (unreachable/timeout/missing format) fully testable offline.
- **Alternatives considered**: Direct `fetch` calls inside services (hard to test), Gutendex
  download links (point at gutenberg.org; rejected).

## R7. Import atomicity, duplicate prevention & file storage

- **Decision**: `POST /library/books { gutenbergId }`:
  1. Look up catalog entry (`404 BOOK_NOT_FOUND` if absent).
  2. Check existing library row for `(default user, gutenbergId)` → `409 ALREADY_IN_LIBRARY`
     with `details.bookId`.
  3. Download EPUB (preferred) or TXT via mirror client; on failure after all mirrors/formats →
     `502 DOWNLOAD_FAILED`, nothing written.
  4. Write to a temp directory under `DATA_DIR/tmp/`, then insert the `books` row (unique
     `(user_id, gutenberg_id)` constraint catches races → on unique violation return `409` and
     delete temp files), then move file atomically to
     `DATA_DIR/books/{user_id}/{book_id}/source.{ext}` and store relative `file_path`.
  5. Any error cleans up temp files and directory so no partial book remains.
- **Rationale**: Database uniqueness guarantees no duplicates even under concurrent clicks;
  temp-then-rename prevents half-written files; relative path keeps the volume portable.
- **Alternatives considered**: Storing file bytes in Postgres (bloats DB, conflicts with
  `decision.md` file layout), relying only on UI disabling (race-prone).

## R8. Web app integration with API

- **Decision**: `web/next.config.ts` defines `rewrites()` mapping `/api/:path*` →
  `${API_INTERNAL_URL}/:path*` (default `http://api:3001`), so browser code calls same-origin
  `/api/...` (no CORS). Server Components call the internal API URL directly. Because
  `cacheComponents: true`, the landing page fetches `/ready` and `/me` inside an async component
  wrapped in `<Suspense>` (with `await connection()` before fetching), keeping a static shell and
  streaming live status. M1 `/search` and `/library` pages are thin Server Component shells that
  render Client Components performing `/api/...` fetches; no `proxy.ts` is added.
  Next.js's external rewrite proxy times out at 30 s by default; a full catalog download measured
  ~70 s from Docker (~5.6 MB gz), so set `experimental.proxyTimeout: 180000` (3 min) and
  `CATALOG_TIMEOUT_MS=120000` so the synchronous full catalog refresh through
  `POST /api/gutenberg/catalog/refresh` cannot time out; raise and record in `decision.md` if a
  full refresh ever approaches that limit (T041 verifies this end-to-end). Also set
  `experimental.proxyClientMaxBodySize: '30mb'`: Next 16 rewrite/dev proxy buffers request
  bodies at a 10 MB default (verified during M2 near-25 MB upload test), so 25 MB uploads hang
  or truncate without this.
- **Rationale**: Matches `decision.md`; avoids Next 16 `proxy.ts` 10 MB body cap (needed for M2
  uploads); Suspense+connection is the documented Next 16 pattern for uncached request-time
  data under Cache Components; `rewrites` have no documented body-size cap.
- **Alternatives considered**: Browser calling `http://localhost:3001` directly with CORS
  (more config, breaks later cookie auth), `proxy.ts` (body cap and deprecation risk).

## R9. Health, readiness & landing page states

- **Decision**: `GET /health` returns `200 { status: "ok" }` (process liveness). `GET /ready`
  runs `SELECT 1` against Postgres: `200 { status: "ready", checks: { database: "ok" } }` or
  `503 { status: "not_ready", checks: { database: "unavailable" } }`. `GET /me` returns the
  default user `{ id, displayName }`. Landing page shows app name, "Running / Ready" badge when
  both `/ready` and `/me` succeed, or "Not ready" with a short reason and retry hint when either
  fails (API unreachable or readiness non-200).
- **Rationale**: Separates liveness from dependency readiness; landing page tests can target a
  presentational `StatusView` component with ready/unavailable props.
- **Alternatives considered**: Landing page only checks `/health` (would show ready while DB is
  down, violating FR-002).

## R10. Quality tooling & test plan

- **Decision**:
  - Each workspace has `package.json` scripts: `lint` (`eslint .`), `format:check`
    (`prettier --check .`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`).
  - `web/` ESLint: flat config with `eslint-config-next/core-web-vitals` +
    `eslint-config-next/typescript` + Prettier compatibility (Prettier handles formatting).
    `api/`: `typescript-eslint` recommended + Prettier config. Both include `.prettierrc`.
  - API tests: Vitest unit tests for mirror selection/catalog parsing/error mapping + integration
    tests using `buildApp()` + `app.inject()` against `db_test` (migrated per run, tables
    truncated between tests) with a fake mirror client and fixture catalog/book files in
    `api/tests/fixtures/`.
  - Web tests: Vitest + jsdom + Testing Library for `StatusView` (ready, not-ready,
    API-unreachable) in M0 and Search/Library client state logic in M1.
  - Smoke check: `docker compose up --build` then `curl http://localhost:3000/api/health`,
    `/api/ready`, `/api/me` through the Next rewrite.
- **Rationale**: Satisfies constitution principle I and II and `decision.md` testing conventions
  without bringing in a browser E2E framework for M0/M1.
- **Alternatives considered**: Playwright/Cypress (explicitly deferred), API-only tests with
  empty web test suite (violates "tests for each feature" and workspace `test` gate).

## R11. Docker Compose & Windows development workflow

- **Decision**: `compose.yml` with:
  - `db`: `postgres:17-alpine`, `127.0.0.1:5432:5432`, named volume `pgdata`, env
    `POSTGRES_USER=bovel`, `POSTGRES_PASSWORD=bovel`, `POSTGRES_DB=bovel`, healthcheck
    `pg_isready`.
  - `db_test`: same image under `profiles: ["test"]`, `127.0.0.1:5433:5432`, database
    `bovel_test`, no persistent volume needed.
  - `api`: build `./api`, bind mount `./api:/app` plus anonymous volume `/app/node_modules`,
    bind mount `./data:/app/data`, env `DATABASE_URL`, `DATA_DIR=/app/data`,
    `GUTENBERG_MIRROR_URLS`, command runs migrations then `npm run dev` (tsx watch); depends on
    `db` healthy; not port-published.
  - `web`: build `./web`, bind mount `./web:/app` plus `/app/node_modules`, env
    `API_INTERNAL_URL=http://api:3001`, `127.0.0.1:3000:3000`, depends on `api`.
- **Rationale**: Anonymous `/app/node_modules` volume keeps Linux dependencies from being
  shadowed by the Windows host folder; bind mounts give hot reload; host-binding to `127.0.0.1`
  enforces local-only access.
- **Alternatives considered**: Building production images for every run (slow feedback loop),
  installing node_modules on Windows host and mounting them (native binary mismatches with
  Alpine).

## R12. API error codes & status mapping

- **Decision**:
  - `400 VALIDATION_ERROR` — invalid query/body (Zod issues in `details`).
  - `404 BOOK_NOT_FOUND` — import requested for a Gutenberg ID absent from the catalog;
    `404 NOT_FOUND` — unknown route.
  - `409 ALREADY_IN_LIBRARY` (details `{ bookId }`), `409 REFRESH_IN_PROGRESS`.
  - `502 DOWNLOAD_FAILED` — all mirrors/formats failed; `502 CATALOG_REFRESH_FAILED` — refresh
    failed, old catalog retained.
  - `503 CATALOG_UNAVAILABLE` — search with no catalog snapshot.
  - `500 INTERNAL_ERROR` — unhandled errors (logged, no stack leaked).
  - `413` is reserved for oversized bodies (Fastify `bodyLimit`) and becomes relevant for M2
    uploads.
- **Rationale**: Extends the `decision.md` convention (`201/400/404/409/413`) with the minimal
  extra codes the spec's error cases require, keeping one error envelope everywhere.
- **Alternatives considered**: Returning `200` with `{ ok: false }` (breaks REST conventions),
  using `500` for upstream failures (less precise for the UI).
