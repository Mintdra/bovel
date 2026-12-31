# Implementation Plan: App Startup and Gutenberg Search & Import (M0–M1)

**Branch**: `001-app-startup-gutenberg-import` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-app-startup-gutenberg-import/spec.md`

## Summary

Deliver two small runnable milestones, one at a time, per `decision.md` and the constitution:

- **M0 — Stack up**: restructure the repo into `web/` (Next.js 16.4.3, React 19.3.0, Tailwind 4)
  and `api/` (Fastify 5 + TypeScript), add Docker Compose (`web`, `api`, `db` on `127.0.0.1`
  only), Postgres migrations with a seeded default local user, API health/readiness/me
  endpoints, a landing page showing ready/not-ready status, and quality tooling in both
  workspaces (`lint`, `format:check`, `typecheck`, `test`).
- **M1 — Gutenberg search + import**: import the Project Gutenberg catalog CSV from an official
  mirror into Postgres (automatic load on startup when empty + synchronous refresh endpoint with
  a mutex and atomic swap), local paginated title/author search (20 per page) with library
  status, one-click import from the mirror (EPUB preferred, TXT fallback) stored as files plus
  Postgres metadata with duplicate prevention, and a library list page.

No scraping; all Gutenberg traffic goes to official mirrors (default `https://gutenberg.pglaf.org`).

## Technical Context

**Language/Version**: TypeScript 5.x (strict) on Node.js 22 (LTS); Next.js 16.4.3, React 19.3.0;
Fastify 5.x; PostgreSQL 17 (`postgres:17-alpine`).

**Primary Dependencies**:
- `web/`: `next`, `react`, `react-dom`, `tailwindcss` + `@tailwindcss/turbopack`; dev: `eslint`,
  `eslint-config-next`, `prettier`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`,
  `@testing-library/jest-dom`; `experimental.proxyClientMaxBodySize: '30mb'` (rewrite/dev proxy
  buffers bodies at 10 MB by default; M2 25 MB uploads need more), and
  `experimental.proxyTimeout: 180000` in `next.config.ts` so a full catalog refresh through the
  rewrite does not hit Next.js's default 30 s proxy timeout (mirror download measured ~70 s from
  Docker, so `CATALOG_TIMEOUT_MS=120000`).
- `api/`: `fastify`, `pg`, `zod`, `csv-parse`; dev: `tsx`, `vitest`, `typescript`, `eslint`,
  `typescript-eslint`, `prettier`, `@types/node`, `@types/pg`.
- No ORM, no HTTP client library (Node 22 global `fetch`), no `proxy.ts`.

**Storage**: PostgreSQL 17 (tables `users`, `schema_migrations`, `gutenberg_catalog`,
`catalog_meta`, `books`; `pg_trgm` extension for search indexes). Raw imported book files on a
bind-mounted data directory `./data:/app/data` at
`/app/data/books/{user_id}/{book_id}/source.{epub|txt}`.

**Testing**: Vitest in both workspaces. API uses `app.inject()` against a dedicated test Postgres
database (`db_test` service under Compose profile `test`, `127.0.0.1:5433`, database
`bovel_test`), with an injected mirror client so no network is used. Web uses Vitest + Testing
Library for status/search/library UI logic. Documented curl/HTTP smoke checks cover the
`/api/*` rewrite chain end-to-end.

**Target Platform**: Local Docker Compose stack on Windows (Docker Desktop), browser UI at
`http://localhost:3000`; only `web` (3000) and `db` (5432; test DB 5433) are published to
`127.0.0.1`; `api` (3001) is reachable only inside the Compose network.

**Project Type**: Web application monorepo (`web/` frontend + `api/` backend service + Postgres).

**Performance Goals**: Landing page reports ready within 60 s of `docker compose up` after first
setup; local catalog search first page in under 2 s (target < 200 ms server-side); catalog
refresh of ~90k CSV rows in a single transaction under ~15 s.

**Constraints**: All published ports on `127.0.0.1`; browser uses same-origin `/api/*` rewritten
to `http://api:3001/*`; never contact `gutenberg.org`; catalog refresh keeps old snapshot on
failure and allows only one refresh at a time; imports are atomic (no partial rows/files) and
unique per `(user_id, gutenberg_id)`; all four quality scripts pass in both `web/` and `api/`.

**Scale/Scope**: Single local user; ~90k catalog rows; personal library of tens to hundreds of
books; 3 web routes (`/`, `/search`, `/library`); 8 API operations (M0: 3; M1 total: 8).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / Constraint | Gate | Status |
|---|---|---|
| I. Code Quality Gate (NON-NEGOTIABLE) | ESLint recommended, Prettier, TS strict in `web/` and `api/`; npm scripts `lint`, `format:check`, `typecheck`, `test`; ESLint CLI (no `next lint`) | PASS |
| II. Tested Features (NON-NEGOTIABLE) | Vitest + Fastify `app.inject()` + test Postgres DB for API; Vitest + RTL for web logic; smoke checks documented | PASS |
| III. Small Runnable Milestones, One at a Time | Plan splits M0 and M1 as independently runnable deliverables; stop after each for confirmation | PASS |
| IV. Simple Explanations of What and Why | Milestone hand-off includes plain-language explanation (process requirement) | PASS |
| V. Step-by-Step Verification and Confirmation Gate | Quickstart + per-milestone manual instructions; wait for confirmation (process requirement) | PASS |
| VI. No Scraping (NON-NEGOTIABLE) | Official Gutenberg mirrors only (`GUTENBERG_MIRROR_URLS`, default pglaf); gutenberg.org never called; tests use fixtures/mocks | PASS |
| Tech & Content Constraints | Monorepo `web/` + `api/`, compose on 127.0.0.1, `/api/*` rewrite, no `proxy.ts`, `decision.md` ADR, Next 16 docs consulted | PASS |
| Development Workflow & Quality Gates | One increment at a time, tests + 4 scripts, explanation, verification steps, confirmation gate | PASS |

No violations; Complexity Tracking is empty.

**Post-Design Re-check (after Phase 1 artifacts)**: PASS — the designed store (Postgres + data
files), mirror-only client, `/api/*` rewrite, error envelope, test plan, and per-workspace quality
scripts all remain compliant with principles I–VI and the Technology & Content Constraints. No new
violations introduced.

## Project Structure

### Documentation (this feature)

```text
specs/001-app-startup-gutenberg-import/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output (/speckit.plan command)
├── data-model.md        # Phase 1 output (/speckit.plan command)
├── quickstart.md        # Phase 1 output (/speckit.plan command)
├── contracts/
│   ├── openapi.yaml     # REST API contract (M0 + M1)
│   └── ui-contract.md   # Screen/state/interaction contract for /, /search, /library
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
bovel/
├── compose.yml                       # web, api, db (+ db_test profile "test")
├── .gitignore                        # add /data, env files, build output
├── decision.md, AGENTS.md, README.md
├── web/                              # moved from repo-root create-next-app scaffold
│   ├── Dockerfile                    # node:22-alpine, dev via bind mount + anonymous node_modules volume
│   ├── package.json                  # scripts: dev, build, start, lint, format:check, typecheck, test
│   ├── next.config.ts                # rewrites /api/:path* -> ${API_INTERNAL_URL}/:path*; cacheComponents
│   ├── tsconfig.json                 # strict
│   ├── eslint.config.mjs, .prettierrc, .prettierignore, vitest.config.ts
│   ├── app/
│   │   ├── layout.tsx, globals.css
│   │   ├── page.tsx                  # M0 landing/status page (Server Component + Suspense)
│   │   ├── search/page.tsx           # M1 search + refresh + import UI
│   │   └── library/page.tsx          # M1 library list UI
│   ├── components/                   # StatusView, Nav, SearchClient, LibraryClient, ImportButton
│   ├── lib/                          # api client helpers (same-origin /api fetch)
│   └── tests/                        # component/UI unit tests
└── api/
    ├── Dockerfile                    # node:22-alpine, dev via bind mount + anonymous node_modules volume
    ├── package.json                  # scripts: dev, build, start, migrate, lint, format:check, typecheck, test
    ├── tsconfig.json                 # strict, NodeNext
    ├── eslint.config.mjs, .prettierrc, .prettierignore, vitest.config.ts, .env.example
    ├── migrations/
    │   ├── 001_users.sql             # users table + seeded default user
    │   ├── 002_gutenberg_catalog.sql # pg_trgm, gutenberg_catalog, catalog_meta
    │   └── 003_books.sql             # books table + unique (user_id, gutenberg_id)
    ├── src/
    │   ├── server.ts                 # run migrations, load catalog if empty, listen :3001
    │   ├── app.ts                    # buildApp(deps) Fastify factory for inject() tests
    │   ├── config.ts                 # env parsing (PORT, DATABASE_URL, GUTENBERG_MIRROR_URLS, DATA_DIR)
    │   ├── db/                       # pool, migrate runner
    │   ├── mirror/                   # MirrorClient interface + HTTP implementation (mirrors, timeout)
    │   ├── services/                 # catalog.ts (load/refresh/search), library.ts (import/list)
    │   ├── routes/                   # health.ts, me.ts, gutenberg.ts, library.ts
    │   ├── schemas/                  # Zod query/body schemas
    │   └── lib/errors.ts             # AppError + error envelope serializer
    └── tests/
        ├── helpers/                  # test DB setup/migrate/truncate, buildApp with fake mirror
        ├── fixtures/                 # sample catalog CSV, sample tiny EPUB/TXT book files
        └── *.test.ts                 # route/contract + service unit/integration tests
```

**Structure Decision**: Two-package monorepo (`web/` + `api/`) with a root `compose.yml`, as
decided in `decision.md`. The existing root Next.js scaffold moves into `web/`; shared
`decision.md`, `AGENTS.md`, `specs/`, `.specify/` remain at the repository root. Each workspace
is independently installable, linted, typechecked, and tested.

### Phase Outputs

- **Phase 0**: [research.md](./research.md) — all technical decisions resolved; no
  `NEEDS CLARIFICATION` remain.
- **Phase 1**: [data-model.md](./data-model.md), [contracts/openapi.yaml](./contracts/openapi.yaml),
  [contracts/ui-contract.md](./contracts/ui-contract.md), [quickstart.md](./quickstart.md).

## Complexity Tracking

> No constitution violations. No complexity exceptions requested.
