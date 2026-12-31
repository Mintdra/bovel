# Bovel

A personal reading and writing website for novels. Read free books from Project Gutenberg, keep
a private library of your own, and (in later milestones) upload webnovels and write your own.

Built as a learning project for REST APIs, Docker, and backend development. Architecture
decisions live in [`decision.md`](./decision.md); specs, plans, and tasks live in
[`specs/`](./specs/).

## Repository layout

- `web/` — Next.js 16 (App Router) + React 19 + Tailwind CSS 4 frontend.
- `api/` — Fastify 5 + TypeScript REST API, with SQL migrations, mirror client, catalog and
  library services.
- `compose.yml` — Docker Compose stack: `web`, `api`, `db` (Postgres 17), and `db_test` under the
  `test` profile. All published ports bind to `127.0.0.1` only.
- `data/` — runtime book storage (`data/books/{user_id}/{book_id}/source.{epub|txt}`), ignored by
  git except `.gitkeep`.
- `specs/001-app-startup-gutenberg-import/` — spec, plan, research, data model, API/UI contracts,
  quickstart, and tasks for M0–M1.

The browser calls the API through the same-origin `/api/*` rewrite in `web/next.config.ts`
(`API_INTERNAL_URL`, default `http://api:3001`). The API is not published to the host.

## Run

```powershell
docker compose up -d --build
```

Open http://localhost:3000.

- `/` — landing/status page showing whether the app is ready and the local user (`Local Reader`).
- `/search` — search the Gutenberg catalog by title or author (20 per page), refresh the catalog,
  and import books with one click.
- `/library` — imported books with title, author, language, format, import date, and source mirror.

On first start the catalog (~78k rows) loads automatically from `https://gutenberg.pglaf.org`.
A full refresh through the browser takes about 70–80 s because the mirror download is ~5.6 MB;
`experimental.proxyTimeout` is set to 180000 ms and `CATALOG_TIMEOUT_MS` to 120000 to allow it.
Never contact `gutenberg.org` directly; all Gutenberg traffic goes to official mirrors.

## Quality gates

Each workspace (`web/` and `api/`) has npm scripts `lint`, `format:check`, `typecheck`, and
`test`.

```powershell
docker compose --profile test up -d db_test
docker compose exec api npm run lint
docker compose exec api npm run format:check
docker compose exec api npm run typecheck
docker compose exec api npm test
docker compose exec web npm run lint
docker compose exec web npm run format:check
docker compose exec web npm run typecheck
docker compose exec web npm test
```

## M0–M2 features

- **M0** — monorepo + Compose stack, Postgres migrations with a seeded default user, `/health`,
  `/ready`, `/me` API endpoints through the `/api` rewrite, landing page ready/not-ready states.
- **M1** — local Gutenberg catalog import from official mirrors (atomic refresh, single refresh
  at a time, old catalog kept on failure, manual Refresh catalog button), local paginated
  title/author search, one-click import (EPUB preferred, TXT fallback) stored as files +
  Postgres metadata with duplicate prevention, and a library page.
- **M2** — TXT/EPUB uploads (25 MB max, 100 MB max unzipped EPUB, private to the local user),
  chapter parsing (TXT strips Project Gutenberg markers and ignores TOC entries; EPUB follows the
  spine and ignores nav/TOC documents), a reader at `/library/<bookId>` with chapter list,
  previous/next navigation, light/dark theme, font size, debounced saved progress (chapter +
  scroll fraction), and book deletion. `experimental.proxyClientMaxBodySize: '30mb'` is set in
  `web/next.config.ts` so 25 MB uploads pass through the Next.js `/api` rewrite.

- **M3** — email/password registration and login (bcrypt hashes), HttpOnly session cookies,
  protected library/reader APIs and pages, first user claims default user's books/progress,
  toggleable registration setting.
- **M4** — private writing workspace at `/write` using a Tiptap rich-text editor: font family
  (`Georgia`, `Times New Roman`, `Arial`, `Courier New`), font size (`12px`–`32px` whitelist),
  bold, italic, underline, headings 1–3, alignment, bullet/numbered lists, undo/redo. Chapters
  store Tiptap JSON validated recursively on the server with Zod; autosave, chapter reordering,
  preview, plain TXT export, and reader rendering of authored chapters as sanitized HTML.

Out of scope: notes/highlights, HTML import, scraping.
