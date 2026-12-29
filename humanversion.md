The frontier is empty — every branch is settled. Here's the consolidated shared understanding:
Goal & working rhythm
A personal novel reading and writing app for webnovels (uploaded TXT/EPUB) and public-domain books from Project Gutenberg, built to learn REST APIs, Docker, and backend development. Deliver small runnable milestones, each with a short simple explanation and a few tests. After each milestone, give step-by-step instructions (commands, what to click, what you should see), then stop and wait for your confirmation before moving on.
Stack & layout
- One repo: web/ (Next.js 16.4.3, React 19, Tailwind 4) + api/ (Fastify, TypeScript) + Postgres, orchestrated by Docker Compose (web, api, db).
- All ports bound to 127.0.0.1 only. Browser calls same-origin /api/* via next.config.ts rewrites to http://api:3001/* (no proxy.ts, avoiding its 10 MB buffer cap; if ever added, set experimental.proxyClientMaxBodySize ≥ 25 MB).
- Book files live on a volume at /app/data/books/{user_id}/{book_id}/; parsed chapters live in Postgres.
Book sources & import
- No scraping. Project Gutenberg catalog pg_catalog.csv.gz comes from the official mirror https://gutenberg.pglaf.org (env-configurable with ordered fallback mirrors), imported into a Postgres gutenberg_catalog table (startup if empty + manual refresh endpoint). Search by title/author locally, paginated 20/page (ILIKE/pg_trgm).
- One-click import by Gutenberg ID; pasted gutenberg.org URLs are parsed to an ID and downloaded from the mirror. TXT and EPUB now, HTML later.
- Local TXT/EPUB upload capped at 25 MB (413 through the rewrite, tested near the limit) and 100 MB unzipped EPUB; uploads private to the uploader.
- Chapter parsing: EPUB spine order, split on h1–h3 while ignoring nav/TOC entries (fallback: one chapter per spine doc); TXT strips PG START/END markers and splits on Chapter/CHAPTER/Part/numbered headings while skipping TOC entries (fallback: single chapter). Tests use saved fixtures: real PG #1342 TXT + EPUB committed locally, plus a synthetic webnovel-style EPUB/TXT with a table of contents.
Users, reader & API conventions
- M0–M2: one seeded default user (fixed UUID); user_id on books and progress. M3: email/password + salted hash + HttpOnly session cookie, first registered user claims the default user's library and then disables that user; registration controlled by a setting (default enabled).
- Reader: library list with delete and "Continue reading", chapter list, chapter view, saved progress (user_id, book_id) → chapter_id, scroll_fraction (0–1, debounced), updated_at, plus light/dark theme and font size.
- JSON API with { items, total, page, pageSize } pagination and { error: { code, message, details? } } errors; Zod validation; 201/400/404/409/413; health/readiness endpoints. Tests: Vitest + Fastify app.inject() against a dedicated test Postgres DB, plus documented smoke checks.
Milestones
- M0 — Stack up: monorepo, Compose, health endpoints, migrations, seeded default user, landing page, tests.
- M1 — Mirror catalog import, search API + UI, one-click import; imported books must be readable in M2.
- M2 — Local uploads, chapter parsing, reader, progress, theme/font size, delete.
- M3 — Login, sessions, default-user migration, registration setting.
- M4 — Writing editor: Tiptap rich text with font family (Georgia, Times New Roman, Arial, Courier New), font size (12–32px whitelist), bold, italic, underline, headings 1–3, alignment (left/center/right/justify on paragraphs and headings), lists with default editor attributes, hardBreak, undo/redo; stored as Tiptap JSON in chapters.content_json and validated server-side recursively with Zod against allowed nodes/marks/attributes and the typography whitelist; authored chapters rendered as sanitized Tiptap HTML while imported chapters use content_text; autosave, chapter reordering, preview, TXT export (formatting dropped), private only; includes a test saving a document using every toolbar button.