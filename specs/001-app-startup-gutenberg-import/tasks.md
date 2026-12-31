---
description: "Task list for App Startup and Gutenberg Search & Import (M0â€“M1)"
---

# Tasks: App Startup and Gutenberg Search & Import (M0â€“M1)

**Input**: Design documents from `/specs/001-app-startup-gutenberg-import/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/openapi.yaml, contracts/ui-contract.md, quickstart.md

**Tests**: Included â€” the spec (SC-011), constitution (Principle II), and `decision.md` require
automated tests for every feature. Write the test tasks in each story first and confirm they fail
before implementing.

**Organization**: Tasks are grouped by user story. In this project the milestones map as:
M0 = Setup + Foundational + User Story 1; M1 = User Stories 2, 3, 4. **Stop after M0 (after T021)
and wait for user confirmation; stop after M1 (after T042) and wait for user confirmation.**

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1â€“US4)
- Every task includes exact file paths

## Path Conventions

- Web app: `web/` (Next.js) and `api/` (Fastify) at repository root
- Migrations: `api/migrations/`, API tests: `api/tests/`, web tests: `web/tests/`
- Data files at runtime: `./data` mounted to `/app/data` in the API container

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Restructure into `web/` + `api/` monorepo and bring up Docker Compose + quality tooling.

- [x] T001 Move the existing root Next.js scaffold into `web/` (`app/`, `public/`, `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `next-env.d.ts`); remove root `.next`; keep `decision.md`, `humanversion.md`, `AGENTS.md`, `specs/`, `.specify/`, `.opencode/` at the repository root
- [x] T002 [P] Configure `web/` quality and test tooling in `web/package.json`, `web/.prettierrc`, `web/.prettierignore`, `web/vitest.config.ts`: scripts `lint` (`eslint .`, never `next lint`), `format:check` (`prettier --check .`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`); add dev deps `prettier`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`; keep TypeScript strict
- [x] T003 [P] Scaffold `api/` workspace: `api/package.json` scripts (`dev` via tsx watch, `build` via tsc, `start`, `migrate`, `lint` via eslint, `format:check`, `typecheck`, `test` via vitest run), deps `fastify`, `pg`, `zod`, `csv-parse`, dev deps `tsx`, `vitest`, `typescript`, `eslint`, `typescript-eslint`, `prettier`, `@types/node`, `@types/pg`; `api/tsconfig.json` (strict, NodeNext), `api/eslint.config.mjs`, `api/.prettierrc`, `api/.prettierignore`, `api/.env.example` (`PORT=3001`, `DATABASE_URL`, `TEST_DATABASE_URL`, `DATA_DIR=/app/data`, `GUTENBERG_MIRROR_URLS=https://gutenberg.pglaf.org`)
- [x] T004 [P] Create `api/Dockerfile` (node:22-alpine, install deps in image, expose 3001)
- [x] T005 [P] Create `web/Dockerfile` (node:22-alpine, install deps in image, expose 3000)
- [x] T006 Create root `compose.yml`: `db` (postgres:17-alpine, `127.0.0.1:5432:5432`, `POSTGRES_USER=bovel`, `POSTGRES_PASSWORD=bovel`, `POSTGRES_DB=bovel`, `pgdata` volume, `pg_isready` healthcheck); `db_test` (profile `test`, `127.0.0.1:5433:5432`, database `bovel_test`); `api` (build `./api`, bind `./api:/app` + anonymous `/app/node_modules`, bind `./data:/app/data`, env `DATABASE_URL`, `DATA_DIR=/app/data`, `GUTENBERG_MIRROR_URLS`, `TEST_DATABASE_URL=postgres://bovel:bovel@db_test:5432/bovel_test`, depends_on `db` healthy, not published); `web` (build `./web`, bind `./web:/app` + anonymous `/app/node_modules`, env `API_INTERNAL_URL=http://api:3001`, `127.0.0.1:3000:3000`, depends_on `api`)
- [x] T007 [P] Update root `.gitignore` (ignore `/data/books`, `/data/tmp`, env files, `node_modules`, `web/.next`, coverage) and create `data/.gitkeep`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared config, database migrations/seed, error envelope, test DB helpers, fixtures, app factory, and the `/api/*` rewrite. MUST be complete before any user story.

- [x] T008 Implement `api/src/config.ts`: parse `PORT` (default 3001), `DATABASE_URL`, `DATA_DIR` (default `/app/data`), `GUTENBERG_MIRROR_URLS` (comma-separated, default `https://gutenberg.pglaf.org`), timeouts (catalog 10 s, book 30 s)
- [x] T009 Implement `api/src/db/pool.ts` and `api/src/db/migrate.ts` (plain SQL runner recording filenames in `schema_migrations(id text PK, applied_at timestamptz NOT NULL DEFAULT now())`, one transaction per migration) + `api/migrations/001_users.sql`: `users(id uuid PK, display_name text NOT NULL, is_default boolean NOT NULL DEFAULT false, disabled_at timestamptz NULL, created_at timestamptz NOT NULL DEFAULT now())`; idempotent seed (`ON CONFLICT (id) DO NOTHING`) of default user id `00000000-0000-4000-8000-000000000001`, `display_name='Local Reader'`, `is_default=true`
- [x] T010 [P] Implement `api/src/lib/errors.ts`: `AppError` + error-codeâ†’status map (`VALIDATION_ERROR` 400, `BOOK_NOT_FOUND`/`NOT_FOUND` 404, `ALREADY_IN_LIBRARY`/`REFRESH_IN_PROGRESS` 409, `DOWNLOAD_FAILED`/`CATALOG_REFRESH_FAILED` 502, `CATALOG_UNAVAILABLE` 503, `INTERNAL_ERROR` 500), error envelope `{ error: { code, message, details? } }`, Fastify setErrorHandler/setNotFoundHandler
- [x] T011 [P] Create test DB helpers `api/tests/helpers/db.ts`: connect using `TEST_DATABASE_URL` (`postgres://bovel:bovel@db_test:5432/bovel_test`), run migrations, truncate tables between tests
- [x] T012 [P] Create committed fixtures in `api/tests/fixtures/`: `catalog.csv` (plain CSV fixture; the fake mirror gzips it in memory for `fetchCatalogCsvGz()`) with â‰¥45 `Text` rows (title/author matches incl. "Pride and Prejudice"/"Austen", >20 matches for a broad term) plus non-`Text` rows and malformed rows; tiny valid `book.epub` and `book.txt` files
- [x] T013 Implement `api/src/app.ts` Fastify factory `buildApp({ pool, mirror, dataDir })` (no routes yet, error/not-found handlers from T010)
- [x] T014 [P] Configure Next.js rewrite in `web/next.config.ts`: `rewrites()` mapping `/api/:path*` -> `${API_INTERNAL_URL || 'http://api:3001'}/:path*`; set `experimental.proxyTimeout: 180000` (3 min) so a full catalog refresh through the rewrite does not hit Next.js's default 30 s proxy timeout (see `decision.md`); do NOT add `proxy.ts`; add `web/lib/api.ts` with internal API base URL + same-origin `/api` fetch helper
- [x] T015 [P] API foundation tests in `api/tests/foundation.test.ts`: migrations create the default user (`00000000-0000-4000-8000-000000000001`, `is_default=true`) and error envelope/not-found shapes match `contracts/openapi.yaml`

**Checkpoint**: Foundation ready â€” user stories can begin. (M0 work continues through Phase 3.)

---

## Phase 3: User Story 1 - App starts and shows it is running (Priority: P1) â€” M0

**Goal**: The stack starts, the landing page shows running/ready or not-ready, and the API answers through the `/api` rewrite.

**Independent Test**: `docker compose up --build`, open `http://localhost:3000` (ready badge + local user), curl `/api/health`, `/api/ready`, `/api/me`, stop `db` and reload (not-ready badge), restart `db` (ready again).

### Tests for User Story 1 (write first, confirm they fail)

- [x] T016 [P] [US1] API contract tests in `api/tests/health.test.ts`: `GET /health` -> `200 {status:"ok"}`; `GET /ready` -> `200 {status:"ready",checks:{database:"ok"}}` and `503 {status:"not_ready",checks:{database:"unavailable"}}` when DB query fails; `GET /me` -> default user `{id, displayName}`
- [x] T017 [P] [US1] Web component tests in `web/tests/status-view.test.tsx`: StatusView renders loading, ready (badge + displayName), not-ready (reason, no success wording), and API-unreachable states per `contracts/ui-contract.md`

### Implementation for User Story 1

- [x] T018 [US1] Implement `api/src/routes/health.ts` with `GET /health`, `GET /ready` (`SELECT 1`), `GET /me` (default user query) and register it in `api/src/app.ts`
- [x] T019 [US1] Implement `api/src/server.ts` entrypoint: run migrations, build app with real pool/mirror/dataDir, listen on `0.0.0.0:3001`, graceful shutdown
- [x] T020 [P] [US1] Implement web landing page: `web/app/page.tsx` (async status component using `await connection()` + fetch `/ready` and `/me` inside `<Suspense>`), `web/components/StatusView.tsx`, update `web/app/layout.tsx` metadata/title to Bovel, keep Tailwind 4 styles
- [x] T021 [US1] **M0 checkpoint**: run `docker compose up --build`; verify landing ready/not-ready and curl `http://localhost:3000/api/health`, `/api/ready`, `/api/me`; run `lint`, `format:check`, `typecheck`, `test` in both `web/` and `api/`; deliver simple explanation + step-by-step verification instructions and **stop for user confirmation**

**Checkpoint**: M0 is complete and independently testable â€” STOP and wait for confirmation before Phase 4.

---

## Phase 4: User Story 2 - Search Gutenberg books by title or author (Priority: P1) â€” M1 part 1

**Goal**: Catalog loads from an official mirror into the local database and can be refreshed manually; users can search by title or author, 20 per page, with catalog status/refresh UI and failure handling.

**Independent Test**: With catalog loaded, search title and author, page through >20 matches, search nonsense (no results), submit blank (prompt), refresh catalog (success, concurrent 409, failure keeps old snapshot searchable).

### Tests for User Story 2 (write first, confirm they fail)

- [x] T022 [P] [US2] Mirror client tests in `api/tests/mirror.test.ts`: ordered fallback across `GUTENBERG_MIRROR_URLS`, timeout/unreachable handling, catalog path `/cache/epub/feeds/pg_catalog.csv.gz`, book paths `/cache/epub/{id}/pg{id}.epub` then `.txt`, never requests `gutenberg.org`
- [x] T023 [P] [US2] Catalog API tests in `api/tests/catalog.test.ts` using fixture CSV + fake mirror (which returns `zlib.gzipSync(catalog.csv)` bytes): import keeps only `Type='Text'` rows and skips malformed rows; refresh updates rows + `catalog_meta.updated_at`/`book_count` atomically; failed refresh returns `502 CATALOG_REFRESH_FAILED`, keeps old catalog rows and `updated_at`, and search still works; concurrent refresh returns `409 REFRESH_IN_PROGRESS`; initial load with a failing mirror sets `lastError`, leaves catalog unavailable (`503`), and a later successful refresh recovers; `GET /gutenberg/catalog` reports `{loaded,loading,refreshing,updatedAt,bookCount,lastError}`; search rejects blank `q` (`400 VALIDATION_ERROR`), invalid `page`/`pageSize` (page â‰¤1, pageSize 1â€“20), returns 20/page with deterministic order and `{items,total,page,pageSize}`, out-of-range page returns `items: []` with real `total`, case-insensitive partial title/author match, authors returned as `string[]` per contract, special-character queries (apostrophes, punctuation, accented letters) return 200 safely with sensible matches, no matches -> `total: 0`, no snapshot -> `503 CATALOG_UNAVAILABLE`, results include `inLibrary`/`libraryBookId`; warm-catalog first-page search completes in under 2 s (SC-003 timing check)
- [x] T024 [P] [US2] Web search UI tests in `web/tests/search-client.test.tsx` (mock `/api` fetch): blank query shows prompt with no request; result rows show title/author/language + In your library marker; pagination controls disabled at boundaries; no-results message keeps query; catalog unavailable message; out-of-range page shows empty state with a return-to-page-1 action; initial-load failure shows a retry action; refresh button shows Refreshingâ€¦/disabled, updates last-updated on success, shows error on failure keeping previous last-updated, 409 shows refresh-in-progress message

### Implementation for User Story 2

- [x] T025 [P] [US2] Create `api/migrations/002_gutenberg_catalog.sql`: `CREATE EXTENSION IF NOT EXISTS pg_trgm`; `gutenberg_catalog(gutenberg_id integer PK CHECK (gutenberg_id > 0), title text NOT NULL, authors text NOT NULL DEFAULT '', language text NOT NULL DEFAULT '', subjects text NOT NULL DEFAULT '', bookshelves text NOT NULL DEFAULT '', issued text NULL)` with `GIN (title gin_trgm_ops)` and `GIN (authors gin_trgm_ops)` indexes; `catalog_meta(id integer PK CHECK (id = 1), updated_at timestamptz NOT NULL, book_count integer NOT NULL CHECK (book_count >= 0))`
- [x] T026 [P] [US2] Create `api/migrations/003_books.sql`: `books(id uuid PK DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), gutenberg_id integer NOT NULL, title text NOT NULL, authors text NOT NULL DEFAULT '', language text NOT NULL DEFAULT '', format text NOT NULL CHECK (format IN ('epub','txt')), source_mirror text NOT NULL, file_path text NOT NULL, imported_at timestamptz NOT NULL DEFAULT now())`, `UNIQUE (user_id, gutenberg_id)`, index `(user_id, imported_at DESC)`
- [x] T027 [P] [US2] Implement mirror client in `api/src/mirror/client.ts`: `MirrorClient` interface (`fetchCatalogCsvGz()`, `fetchBookFile(gutenbergId, format)` returning bytes + mirror URL), HTTP impl using `fetch` + `AbortSignal.timeout` (10 s catalog, 30 s book), tries mirrors in order, never `gutenberg.org`
- [x] T028 [US2] Implement catalog service and schemas in `api/src/services/catalog.ts` and `api/src/schemas/gutenberg.ts`: gunzip + CSV parse (keep `Type='Text'`, skip invalid/empty IDs), batched inserts inside one transaction replacing catalog + updating `catalog_meta`, in-process initial-load/refresh flags and mutex (`try/finally`), startup initial load when no snapshot exists, search with `ILIKE '%'||q||'%'` on `title`/`authors` ordered `(title ILIKE q||'%') DESC, gutenberg_id ASC` with `LIMIT/OFFSET`, left join books for `inLibrary`/`libraryBookId`, split raw `authors` text on `;`, trim, drop blanks so API returns `authors: string[]`; Zod schemas: `q` trimmed non-empty max 200, `page` integer â‰¥1 default 1, `pageSize` integer 1â€“20 default 20
- [x] T029 [US2] Implement catalog routes in `api/src/routes/gutenberg.ts` (`GET /gutenberg/catalog`, `POST /gutenberg/catalog/refresh` synchronous 200 `{updatedAt,bookCount}` / 409 / 502, `GET /gutenberg/search` 200/400/503), register in `api/src/app.ts`, and trigger initial catalog load from `api/src/server.ts` when unavailable
- [x] T030 [P] [US2] Implement search UI: `web/app/search/page.tsx`, `web/components/SearchClient.tsx`, shared `web/components/Nav.tsx` (Bovel / Search / Library) added to `web/app/layout.tsx`, per `contracts/ui-contract.md` (explicit submit, pagination, catalog status line + last-updated, Refresh catalog button + pending/errors, blank prompt, no results, out-of-range empty state with link back to page 1, initial-load failure retry action, live-region messages); results show title/author/language and an "In your library" marker when `inLibrary` is true, with no Import button in US2 (Import action is added in T036)

**Checkpoint**: Search + catalog refresh work end-to-end; import UI not yet present.

---

## Phase 5: User Story 3 - Import a book and see it in the library (Priority: P1) â€” M1 part 2

**Goal**: One-click import from search results downloads EPUB (preferred) or TXT from the mirror, stores file + metadata with no duplicates, and lists it in the library; failures leave no partial data.

**Independent Test**: Import from a search result -> success + appears in `/library`; repeat import (and concurrent requests) -> 409, single row; all mirrors fail -> 502, library unchanged, retry works.

### Tests for User Story 3 (write first, confirm they fail)

- [x] T031 [P] [US3] Library API tests in `api/tests/library.test.ts` with fake mirror + fixture book files: `POST /library/books {gutenbergId}` returns `201` with library book; EPUB preferred when available; TXT fallback when EPUB missing; invalid body -> `400 VALIDATION_ERROR`; ID absent from catalog -> `404 BOOK_NOT_FOUND`; duplicate sequential -> `409 ALREADY_IN_LIBRARY` with `details.bookId`; concurrent duplicate requests -> exactly one `201` and one `409`, one row; all mirrors fail -> `502 DOWNLOAD_FAILED` with no row and no leftover files under `DATA_DIR`; `GET /library/books` returns `{items,total,page,pageSize}` newest-first with title/authors/language/format/sourceMirror/importedAt, empty list `total: 0`
- [x] T032 [P] [US3] Web tests: extend `web/tests/search-client.test.tsx` for Import button states (Importingâ€¦/disabled, success message + In your library marker, 409 already-in-library info, 502 error + retry enabled); add `web/tests/library-client.test.tsx` for loading, empty state with Search link, list rows with format badge/import date/source host, pagination, error banner

### Implementation for User Story 3

- [x] T033 [US3] Implement library service + schemas in `api/src/services/library.ts` and `api/src/schemas/library.ts`: import flow (catalog lookup, duplicate check, download EPUB then TXT via mirror client, write temp file under `DATA_DIR/tmp/`, insert `books` row capturing snapshot fields, unique-violation -> `409 ALREADY_IN_LIBRARY`, atomic move to `DATA_DIR/books/{user_id}/{book_id}/source.{ext}`, store relative `file_path`), cleanup temp files/directories on any failure; list books paginated newest first
- [x] T034 [US3] Implement library routes in `api/src/routes/library.ts` (`GET /library/books`, `POST /library/books`) and register them in `api/src/app.ts`
- [x] T035 [P] [US3] Implement library page: `web/app/library/page.tsx` and `web/components/LibraryClient.tsx` per `contracts/ui-contract.md` (loading, empty state with link to `/search`, list rows, format badge, local import date, source mirror host, pagination, error + retry)
- [x] T036 [P] [US3] Add import action: `web/components/ImportButton.tsx` + update `web/components/SearchClient.tsx` to call `POST /api/library/books`, handle 201/409/502 per UI contract and update the row's In your library state without a full page reload

**Checkpoint**: M1 search + import + library fully work end-to-end.

---

## Phase 6: User Story 4 - Imported books are kept ready for later reading (Priority: P2)

**Goal**: Prove that imported books retain complete content and metadata on disk/database across restarts, without re-downloading, so M2 can read them.

**Independent Test**: Import a book, rebuild the app/pool (simulated restart) with the mirror client stubbed to throw, confirm `/library/books` still lists it with `gutenbergId`, `title`, `authors`, `language`, `format`, `sourceMirror`, `importedAt`, and the file at `DATA_DIR/<file_path>` contains the full fixture bytes.

- [x] T037 [US4] Add persistence/M2-readiness tests in `api/tests/library-persistence.test.ts`: file exists at `DATA_DIR/<file_path>` with exact downloaded bytes; all identifying fields stored; after closing pool/building a new app instance with a failing mirror client, `GET /library/books` still returns the book (no network/re-download) and duplicate import attempt returns 409 without touching the mirror

**Checkpoint**: Imported books are verified ready for M2.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, cleanup, full quality gates, and M1 hand-off.

- [x] T038 [P] Update root `README.md`: project overview, repo layout (`web/`, `api/`, `specs/`, `decision.md`), how to run `docker compose up --build`, quality scripts per workspace, test DB commands (`docker compose --profile test up -d db_test`), M0/M1 feature summary
- [x] T039 [P] Clean up leftover scaffold artifacts and verify `.gitignore` covers `/data/books`, `/data/tmp`, `web/.next`, coverage, env files; ensure `data/.gitkeep` exists and no secrets committed
- [x] T040 Run full quality gates in both workspaces via Compose (`npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run test` for `api` and `web` with `db_test` up) and curl smoke checks through `http://localhost:3000/api/health`, `/api/ready`, `/api/me`; fix all failures
- [x] T041 Full catalog refresh through the Next.js rewrite check (run after T040): with the full-size catalog (~90k rows from the real mirror), call `POST http://localhost:3000/api/gutenberg/catalog/refresh` and confirm it completes without timing out (HTTP 200, `updatedAt` changes, `bookCount` ~90k, search still works, duration recorded); `web/next.config.ts` has `experimental.proxyTimeout: 180000` with `CATALOG_TIMEOUT_MS=120000` â€” if a full refresh can exceed that, raise the value, rerun, and record the new value in `decision.md`
- [x] T042 **M1 checkpoint**: follow `quickstart.md` M1 validation steps (auto catalog load, search title/author, pagination, no results, blank query, refresh success/concurrent/failure, import, duplicate 409, library, restart persistence, no `gutenberg.org` traffic); deliver simple explanation + step-by-step verification instructions and **stop for user confirmation**

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies â€” starts immediately; T001 before T002; T006 after T001â€“T005
- **Foundational (Phase 2)**: Depends on Setup â€” blocks all user stories; T013 depends on T008/T010; T015 depends on T009/T010/T011
- **US1 (Phase 3)**: Depends on Foundational â€” completes **M0**; stop at T021 for user confirmation
- **US2 (Phase 4)**: Depends on US1 confirmation (M1 starts) and Foundational; T028 depends on T025 + T027; T029 depends on T028
- **US3 (Phase 5)**: Depends on US2 (`003_books.sql`, search page, catalog entry lookup) and its tests; T033 depends on T031 + T026; T034 depends on T033; T035/T036 depend on T032 (+ T030/T034)
- **US4 (Phase 6)**: Depends on US3 (import + library endpoints)
- **Polish (Phase 7)**: Depends on US4; T041 requires T040; M1 checkpoint T042 requires all tasks complete

### Within Each User Story

- Tests are written first and MUST fail before implementation
- Models/migrations before services; services before routes; routes before UI wiring
- Complete each story before moving on; stop at M0 (T021) and M1 (T042) checkpoints

### Parallel Opportunities

- Setup: T002, T003, T004, T005 can run together after T001; T007 can run with T006
- Foundational: T010, T011, T012, T014 are parallel; T015 can run once parts exist
- US1: T016 and T017 in parallel; T020 (web) can run alongside T019 (api entrypoint)
- US2: T022, T023, T024 in parallel (tests); T025 and T026 in parallel (migrations); T027 in parallel with migrations; T030 can run alongside T029 after tests
- US3: T031 and T032 in parallel (tests); T035 (library page) and T036 (import action) in parallel after their tests/endpoints
- Polish: T038 and T039 in parallel

## Parallel Example: User Story 2

```text
# Tests (write first, run in parallel):
Task: "Mirror client tests in api/tests/mirror.test.ts"
Task: "Catalog API tests in api/tests/catalog.test.ts"
Task: "Web search UI tests in web/tests/search-client.test.tsx"

# Migrations + mirror client (different files, parallel):
Task: "Create api/migrations/002_gutenberg_catalog.sql"
Task: "Create api/migrations/003_books.sql"
Task: "Implement api/src/mirror/client.ts"
```

## Implementation Strategy

### Milestone M0 (MVP foundation) â€” User Story 1

1. Complete Phase 1 Setup and Phase 2 Foundational.
2. Complete Phase 3 (US1: health/ready/me + landing page).
3. Run T021 checkpoint, give explanation + step-by-step instructions, **STOP for user confirmation**.

### Milestone M1 â€” User Stories 2, 3, 4

1. After M0 confirmation, complete Phase 4 (US2: catalog load/refresh + search API/UI).
2. Complete Phase 5 (US3: import API + library UI + import button).
3. Complete Phase 6 (US4: persistence/M2-readiness verification).
4. Complete Phase 7 polish, full-refresh-through-rewrite check (T041), and T042 checkpoint, give explanation + step-by-step instructions, **STOP for user confirmation**.

### Parallel Team Strategy

With multiple developers: Setup + Foundational together; then US1; after M0 confirmation US2 and US3 backend can overlap once US2's migration 003 and catalog service exist (US3 import depends on catalog lookup + `books` table). US4 follows US3.

---

## Notes

- `[P]` tasks touch different files with no incomplete dependencies
- `[Story]` labels apply only in story phases (US1â€“US4)
- Tests are required by the constitution and spec; keep them green in both workspaces
- Never call `gutenberg.org`; all mirror access via `GUTENBERG_MIRROR_URLS`, tests use fake mirror + committed fixtures
- Exact constraints from `data-model.md` are quoted in T009, T025, T026, T033
- Stop at T021 and T042 and wait for the user's confirmation before continuing
