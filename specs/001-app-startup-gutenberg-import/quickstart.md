# Quickstart & Validation Guide: M0 & M1

Validation/run guide for the feature. It references the [REST contract](./contracts/openapi.yaml),
[UI contract](./contracts/ui-contract.md), and [data model](./data-model.md) instead of
duplicating them.

## Prerequisites

- Docker Desktop installed and running (Windows), with Docker Compose v2.
- Repo at `C:\Users\MSI PC\OneDrive\Desktop\projects\bovel`.
- Ports `127.0.0.1:3000` and `127.0.0.1:5432` free (and `127.0.0.1:5433` for tests).
- Network access to official Gutenberg mirrors for catalog/import (tests use fixtures, no
  network).

## Run the stack

```powershell
docker compose up --build
```

Services: `web` on `http://localhost:3000`, `api` internal only (`http://api:3001`), `db` on
`127.0.0.1:5432`. The API applies migrations and seeds the default user on startup.

## Quality gates (run in both workspaces)

```powershell
docker compose exec api npm run lint
docker compose exec api npm run format:check
docker compose exec api npm run typecheck
docker compose exec api npm run test
docker compose exec web npm run lint
docker compose exec web npm run format:check
docker compose exec web npm run typecheck
docker compose exec web npm run test
```

For the API tests to reach a test database, start it first (profile `test`) and ensure `api`
receives `TEST_DATABASE_URL=postgres://bovel:bovel@db_test:5432/bovel_test`:

```powershell
docker compose --profile test up -d db_test
docker compose exec api npm run test
```

All four scripts MUST pass in both workspaces before M0/M1 is considered done.

## M0 validation — app starts and landing page shows it is running

1. Start the stack (`docker compose up --build`), wait for `db` healthy and `api`/`web` started.
2. Open `http://localhost:3000`.
   - Expected: app name, **Running — ready** badge, default user display name.
3. Check the proxy chain:
   ```powershell
   curl.exe http://localhost:3000/api/health   # {"status":"ok"}
   curl.exe http://localhost:3000/api/ready    # {"status":"ready","checks":{"database":"ok"}}
   curl.exe http://localhost:3000/api/me       # default user id + displayName
   ```
4. Simulate not-ready: stop the database (`docker compose stop db`), reload `http://localhost:3000`.
   - Expected: **Not ready** badge with a database-unavailable reason, no false success.
   - Restore with `docker compose start db`; reload shows ready again.
5. Automated: `api` tests cover `/health`, `/ready` (200/503), `/me`; `web` tests cover
   `StatusView` ready/not-ready/unreachable states.

## M1 validation — search, refresh, import, library

1. Start the stack; open `http://localhost:3000/search`.
   - On first start with an empty catalog, the catalog loads from the mirror automatically; the
     status line shows last-updated time once loaded. If it fails, "Catalog not available yet"
     plus a retry action appears.
2. Search title: type `pride prejudice` and press Enter.
   - Expected: rows with title + author (Jane Austen for #1342), at most 20 per page, page
     indicator and total results, Import buttons, and the first page returns within 2 seconds.
3. Search author: type `Austen`.
   - Expected: books by Austen (including *Pride and Prejudice*); previously imported books show
     "In your library" instead of Import.
4. Pagination: search a broad term (e.g. `the`), go to page 2, then back to page 1.
   - Expected: 20 rows per page, Next/Previous disabled at boundaries.
5. No results: search `zzzznotabook`.
   - Expected: "No books found", query stays in the input, no error state.
6. Empty query: clear the input and submit.
   - Expected: prompt to enter a title or author; no request.
7. Refresh catalog: click **Refresh catalog**.
   - Expected: button shows "Refreshing…" and is disabled; on success the last-updated time
     changes. Trigger a second refresh while one is running (e.g. second tab or API call):
     rejected with `409 REFRESH_IN_PROGRESS`. Simulate failure (e.g. temporarily set
     `GUTENBERG_MIRROR_URLS` to an unreachable official-mirror URL or use API tests): error banner
     shows, last-updated time unchanged, searches still work.
   - Full-refresh check through the rewrite: with the full ~90k-row catalog, the same
     `POST http://localhost:3000/api/gutenberg/catalog/refresh` completes without timing out
     (Next.js rewrite proxy timeout is set to 180000 ms via `experimental.proxyTimeout` and
     `CATALOG_TIMEOUT_MS=120000`; raise them and update `decision.md` if a full refresh ever
     approaches those limits).
8. Import: on a result for a book not in the library, click **Import**.
   - Expected: button shows "Importing…" then "Added to your library: <title>", row becomes "In
     your library". Open `http://localhost:3000/library`: the book is listed with title, author,
     language, format badge (`EPUB` preferred), import date, source mirror.
9. Duplicate: search the same book again → it shows "In your library". Repeat
   `POST /api/library/books {"gutenbergId":1342}` via curl:
   ```powershell
   curl.exe -i -X POST http://localhost:3000/api/library/books -H "Content-Type: application/json" -d "{\"gutenbergId\":1342}"
   ```
   - Expected: `409` with `ALREADY_IN_LIBRARY`; library still has exactly one entry.
10. Failed download: with tests (fake mirror) or by pointing `GUTENBERG_MIRROR_URLS` at an
    unreachable host, import a catalog book:
    - Expected: `502 DOWNLOAD_FAILED`; error shown; library unchanged; retry possible after
      restoring the mirror.
11. Persistence / M2 readiness: `docker compose restart api web`, then open `/library`.
    - Expected: books still listed. File exists on host at
      `data/books/<default-user-id>/<book-id>/source.epub` (or `.txt`), and DB row has
      `gutenberg_id`, title, authors, language, format, `file_path`, `source_mirror`.
12. No scraping check: grep API source/tests for `gutenberg.org` usage; only official mirror URLs
    (default `https://gutenberg.pglaf.org`) are requested. Optional: inspect API logs while
    searching/importing to confirm no request to `gutenberg.org` and searches make no external
    requests.

## Expected automated coverage map

| Area | Where |
|---|---|
| Foundation: migration seed default user, error envelope | `api/tests/foundation.test.ts` |
| `/health`, `/ready`, `/me` contracts | `api/tests/health.test.ts` |
| Mirror selection, EPUB→TXT preference, all-fail error | `api/tests/mirror.test.ts` |
| Catalog parse (CSV fixture via in-memory gzip, skip non-Text), atomic refresh, old snapshot on failure, concurrent refresh 409, initial-load failure + recovery, search validation/pagination/no results/out-of-range/special characters/string[] authors/2 s timing | `api/tests/catalog.test.ts` |
| Import 201, duplicate 409 (sequential + concurrent), 404 unknown ID, 502 download failure leaves no row/file, file layout, library list | `api/tests/library.test.ts` |
| Persistence / M2 readiness | `api/tests/library-persistence.test.ts` |
| Landing status states | `web/tests/status-view.test.tsx` |
| Search/library UI state logic | `web/tests/search-client.test.tsx`, `web/tests/library-client.test.tsx` |
