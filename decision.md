# Bovel — Shared Understanding & Decisions

Personal novel reading and writing app and website: read webnovels (user-supplied TXT/EPUB) and free ebooks from Project Gutenberg, and write your own novels. Built as a learning project for REST APIs, Docker, and backend development.

## Working rhythm
- Small runnable milestones, each with a short, simple explanation of the REST/Docker/backend concepts and a few tests.
- After each milestone: provide step-by-step instructions (commands to run, what to click in the browser, what you should see), then **stop and wait for your confirmation** before continuing.

## Stack & repository layout
- Single repo with separate `web/` and `api/` folders:
  - `web/`: Next.js 16.4.3, React 19.3.0, Tailwind CSS 4 (existing `create-next-app` scaffold).
  - `api/`: Fastify + TypeScript REST API.
  - Postgres database.
- Docker Compose orchestrates `web`, `api`, `db`; all ports bound to `127.0.0.1` only (web `3000`, api internal `3001`, Postgres `5432`; test database `db_test` on `127.0.0.1:5433`).
- Same-origin `/api/*` via `next.config.ts` rewrites to `http://api:3001/*`; Next.js Server Components fetch the internal API URL directly. Avoids CORS and supports HttpOnly session cookies in M3.
  - Next.js 16 request-body buffering fact (verified by testing a near-25 MB upload through `/api/library/upload`): the dev rewrite proxy buffers request bodies with a 10 MB default and logs `Request body exceeded 10MB for /api/library/upload`; larger multipart uploads hang/truncate. Set `experimental.proxyClientMaxBodySize: '30mb'` in `web/next.config.ts` (25 MB upload + multipart overhead) so near-25 MB uploads pass through `/api` rewrite. `proxy.ts` is still not used; if added, keep its limit ≥ 25 MB too.
  - Next.js rewrite proxy timeout: external rewrites default to a 30 s proxy timeout. A full Gutenberg catalog download from `gutenberg.pglaf.org` measured ~70 s from the Docker network (~5.6 MB gz), plus parse/insert of ~90k rows. Set `experimental.proxyTimeout: 180000` (3 min) in `web/next.config.ts`, and set `CATALOG_TIMEOUT_MS=120000` (download) / `BOOK_TIMEOUT_MS=30000` for mirror requests, so a full refresh through `/api/gutenberg/catalog/refresh` does not time out; raise these and update this note if a full refresh ever approaches the limit.
- Raw book files stored on a Docker volume / bind mount at `/app/data/books/{user_id}/{book_id}/`, outside the built image; parsed chapter records stored in Postgres.

## Book sources & import
- **No scraping** of webnovel sites.
- Project Gutenberg:
  - Default mirror `https://gutenberg.pglaf.org` (verified working from this machine: `cache/epub/{ID}/pg{ID}.txt` and `.epub`), configurable via environment variable with an ordered fallback list of official mirrors.
  - Never download from `gutenberg.org` (its robot policy blocks automated tools); pasted `gutenberg.org` URLs are parsed to a book ID and fetched from the mirror instead.
  - Project Gutenberg has no official REST API. Import `pg_catalog.csv.gz` (columns `Text#, Type, Issued, Title, Language, Authors, Subjects, LoCC, Bookshelves`, ~5.5 MB gz) from the mirror into a Postgres `gutenberg_catalog` table, skipping non-`Text` rows. Import on startup if empty; `GET /api/gutenberg/catalog` reports catalog status (`loaded`, `loading`, `refreshing`, `updatedAt`, `bookCount`, `lastError`) and `POST /api/gutenberg/catalog/refresh` performs a synchronous refresh: single in-process refresh guard (second request gets `409 REFRESH_IN_PROGRESS`), atomic transaction swap of rows + `catalog_meta`, `200 { updatedAt, bookCount }` on success, `502 CATALOG_REFRESH_FAILED` on failure with the old snapshot and `updated_at` unchanged.
  - `GET /api/gutenberg/search`: local paginated title/author search (20 per page, `ILIKE` or `pg_trgm`), no external API call at query time.
  - One-click import by Gutenberg ID (title search → Import button). Books imported in M1 must be readable in M2.
  - Supported import formats (EPUB preferred, TXT fallback) are checked from the mirror at import time (`cache/epub/{id}/pg{id}.epub`, `.txt`); the catalog CSV has no format column, so formats are not stored in `gutenberg_catalog`.
- Local uploads: TXT and EPUB only (HTML later). Uploaded files are private to the uploader (`user_id`), and must survive into later milestones.
- Limits: **25 MB** per upload (Fastify `bodyLimit` + explicit `413`), **100 MB** unzipped EPUB size cap during extraction (zip-bomb protection). Test a near-25 MB upload through the Next.js rewrite.

## Chapter parsing
- EPUB: walk the spine in order, split on XHTML `h1`–`h3` headings, **ignore table of contents / nav entries**, fall back to one chapter per spine document if no headings.
- TXT: strip Project Gutenberg `*** START/END OF THE PROJECT GUTENBERG EBOOK ... ***` blocks, split on `Chapter`/`CHAPTER`/`Part`/numbered headings, **ignore table of contents entries**, fall back to a single chapter.
- Test with real/saved fixtures: commit Project Gutenberg #1342 (*Pride and Prejudice*) TXT + EPUB files locally as fixtures so tests do not download; plus a **made-up** webnovel-style EPUB and TXT sample containing a table of contents to verify TOC-ignoring and chapter splitting.

## Users & authentication
- Milestones M0–M2: **no login**. One seeded default user with a fixed UUID; `user_id` on books and reading progress from day one.
- M3 (next milestone after reading): email + password registration/login, salted password hashing (argon2/bcrypt — implemented with `bcryptjs`), HttpOnly session cookie (`bovel_session`, hashed session tokens in a `sessions` table in Postgres, 30-day expiry). The first registered user claims/owns the seeded default user's books and progress, then the default user is disabled. Registration is a toggleable setting (`ALLOW_REGISTRATION` env override or `app_settings.allow_registration`, default enabled; `PUT /api/auth/settings` toggles DB setting) — not permanently locked. Library/upload/reader/progress/delete APIs and `/search`, `/library`, `/library/[bookId]` pages require sign-in; Gutenberg catalog search/status/refresh stay public (search marks `inLibrary` only for a signed-in user).

## Reader (M2 scope)
- Library list with metadata, delete, and "Continue reading" action.
- Chapter list, chapter reading view, light/dark theme, font size.
- `reading_progress`: one row per `(user_id, book_id)` with `chapter_id`, `scroll_fraction` (0–1, viewport-independent), `updated_at`; saved debounced on chapter change/scroll.
- No notes, bookmarks, highlights, or writing editor in M2.

## REST API & testing conventions
- JSON responses; paginated lists as `{ "items": [...], "total": N, "page": 1, "pageSize": 20 }`.
- Errors as `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }`.
- Zod request validation; status codes: `201` created, `400` bad input, `404` not found, `409` duplicate, `413` file too large.
- M1 additions to the error convention: `404 BOOK_NOT_FOUND`, `409 ALREADY_IN_LIBRARY`, `409 REFRESH_IN_PROGRESS`, `502 DOWNLOAD_FAILED`, `502 CATALOG_REFRESH_FAILED`, `503 CATALOG_UNAVAILABLE`, `500 INTERNAL_ERROR` (same error envelope); `413` stays reserved for oversized bodies.
- Health/readiness endpoints on the API.
- Tests: Vitest + Fastify `app.inject()` against a dedicated test Postgres database (Compose service `db_test` under profile `test`, `127.0.0.1:5433`, database `bovel_test`, `TEST_DATABASE_URL=postgres://bovel:bovel@db_test:5432/bovel_test`), plus documented curl/HTTP smoke checks for the web/proxy side. No browser E2E framework in M0.

## Writing editor (M4)
- **Tiptap rich text editor**, not plain text/Markdown.
- Toolbar: font family, font size, bold, italic, underline, headings 1–3, alignment (left, center, right, justify), ordered/unordered lists, undo/redo.
- Allowed font families: `Georgia`, `Times New Roman`, `Arial`, `Courier New`.
- Allowed font sizes: `12px`, `14px`, `16px`, `18px`, `20px`, `24px`, `32px`.
- Content stored as Tiptap JSON in `chapters.content_json`; imported chapters use `chapters.content_text` (both nullable). Authored chapters are rendered in the reader as sanitized Tiptap HTML restricted to the configured nodes/marks; imported chapters render as paragraphs with preserved line breaks.
- Server-side recursive Zod validation of the Tiptap JSON before saving: allowed nodes (`doc`, `paragraph`, `heading` levels 1–3, `bulletList`, `orderedList`, `listItem`, `text`, `hardBreak`), marks (`bold`, `italic`, `underline`, `textStyle` restricted to the font whitelist), `textAlign` (`left`, `center`, `right`, `justify`) on paragraphs and headings, and the default list attributes produced by the editor. Reject unknown nodes, marks, attributes, or out-of-whitelist values with `400 VALIDATION_ERROR`.
- Features: autosave, chapter reordering, create/edit/delete books and chapters, preview, TXT export (formatting dropped), private to the logged-in user only, no public publishing.
- Include a test that saves a document using every toolbar button.

## Milestone sequence
- **M0 — Stack up**: `web/` + `api/` monorepo, Docker Compose (`web`, `api`, `db` on `127.0.0.1`), Fastify health/readiness, Postgres migrations, seeded default user, Next.js landing page, tests.
- **M1 — Gutenberg search + import**: mirror catalog CSV import, `GET /api/gutenberg/search`, search UI, one-click import from mirror (TXT/EPUB), library listing, tests. Imported books must be readable in M2.
- **M2 — Local uploads + reader**: TXT/EPUB upload with size limits, chapter parsing (TOC ignored), reader with chapter list, progress saving, theme/font size, delete, tests.
- **M3 — Login**: email/password, HttpOnly session cookie, default-user data migration to first registered user, registration setting, tests.
- **M4 — Writing editor**: Tiptap rich text as specified above, tests.

## Environment facts
- Starting repo: clean Next.js 16.4.3 + React 19.3.0 + Tailwind 4 `create-next-app` scaffold with Spec Kit PowerShell tooling; no existing API, DB, Docker files, or tests.
- Installed: Node v22.20.0, npm 10.9.3, Docker 29.8.1, Python 3.14.6, git 2.54.0.windows.1.
- Next.js 16 has breaking changes; consult `node_modules/next/dist/docs/` before writing code (per `AGENTS.md`).
