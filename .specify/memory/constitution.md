<!--
Sync Impact Report
==================
Version change: unfilled template -> 1.0.0 (initial ratification)
Modified principles:
  - [PRINCIPLE_1_NAME] -> I. Code Quality Gate (NON-NEGOTIABLE)
  - [PRINCIPLE_2_NAME] -> II. Tested Features (NON-NEGOTIABLE)
  - [PRINCIPLE_3_NAME] -> III. Small Runnable Milestones, One at a Time
  - [PRINCIPLE_4_NAME] -> IV. Simple Explanations of What and Why
  - [PRINCIPLE_5_NAME] -> V. Step-by-Step Verification and Confirmation Gate
  - (new) -> VI. No Scraping (NON-NEGOTIABLE)
Added sections:
  - Technology & Content Constraints
  - Development Workflow & Quality Gates
  - Governance
Removed sections: none
Follow-up TODOs: none
-->

# Bovel Constitution

## Core Principles

### I. Code Quality Gate (NON-NEGOTIABLE)

Both `web/` and `api/` MUST use ESLint with recommended rules, Prettier, and TypeScript
strict mode. Each workspace MUST expose npm scripts named `lint`, `format:check`,
`typecheck`, and `test`. Lint MUST be run through the ESLint CLI (`eslint`), never
`next lint`. `npm run lint`, `npm run format:check`, `npm run typecheck`, and
`npm run test` MUST all pass in both workspaces before any milestone is considered done.

Rationale: consistent formatting, static checks, and strict typing keep a learning codebase
readable and catch errors before they reach the browser or database.

### II. Tested Features (NON-NEGOTIABLE)

Every feature MUST ship with automated tests that cover its behavior. API tests MUST use
Vitest with Fastify `app.inject()` against a dedicated test Postgres database, per
`decision.md`; parsing and validation logic MUST have unit tests. A feature without passing
tests is incomplete and MUST NOT be presented as done.

Rationale: tests prove each milestone works, prevent regressions across milestones, and are
part of the learning goal.

### III. Small Runnable Milestones, One at a Time

Work MUST proceed in small, independently runnable milestone increments, delivered one at a
time. At the end of each milestone the application MUST start and run locally through Docker
Compose. Work on the next milestone MUST NOT begin until the current milestone has been
confirmed.

Rationale: small runnable increments make REST, Docker, and backend concepts easy to absorb
and keep every step verifiable.

### IV. Simple Explanations of What and Why

Every milestone delivery MUST include a short, simple explanation of what was built and why,
including the REST, Docker, and backend concepts involved. Explanations MUST avoid
unexplained jargon and MUST be understandable to a learner.

Rationale: the project exists to learn backend development; explanations turn working code
into understanding.

### V. Step-by-Step Verification and Confirmation Gate

Every milestone delivery MUST end with step-by-step instructions for the user to test the work
personally: the exact commands to run, what to click in the browser, and what the user should
see. After delivering those instructions the agent MUST stop and wait for explicit user
confirmation that the milestone works before continuing.

Rationale: the user verifies every increment first-hand, and the confirmation gate keeps the
user in control of pace and scope.

### VI. No Scraping (NON-NEGOTIABLE)

The application MUST NOT scrape webnovel sites or `gutenberg.org`. Books enter the system only
through explicit user imports: Project Gutenberg books fetched from official mirrors (never
`gutenberg.org` directly, including when a `gutenberg.org` URL is pasted) and user-uploaded
files. A new content source MUST NOT be added unless it has an official, permitted API or
explicit permission from the rights holder.

Rationale: scraping violates site terms and robots policies and is fragile; permitted imports
keep the project lawful and reliable.

## Technology & Content Constraints

- The repository is a single monorepo with `web/` (Next.js 16.x, React 19, Tailwind CSS 4) and
  `api/` (Fastify with TypeScript), backed by PostgreSQL and orchestrated with Docker Compose.
- All published ports MUST bind to `127.0.0.1` only.
- The browser MUST call the backend through the same-origin `/api/*` rewrite in
  `next.config.ts`; `proxy.ts` MUST NOT be added unless its body buffer limit is at least the
  upload limit.
- Uploads are limited to TXT and EPUB, capped at 25 MB per file and 100 MB unzipped EPUB, and
  are private to the uploader.
- `decision.md` is the architectural decision record; deviations from it MUST be recorded there
  before implementation.
- Next.js 16 has breaking changes; its bundled documentation in `node_modules/next/dist/docs/`
  MUST be consulted before writing framework code (per `AGENTS.md`).

## Development Workflow & Quality Gates

1. Implement one milestone increment at a time, in the order recorded in `decision.md`.
2. Write tests for every feature and run `lint`, `format:check`, `typecheck`, and `test` in
   both `web/` and `api/`; all MUST pass before presenting the milestone.
3. Present the milestone with a simple explanation of what was built and why.
4. Provide step-by-step manual verification instructions (commands, browser clicks, expected
   results).
5. Stop and wait for explicit user confirmation before starting the next milestone.
6. Record any agreed change to architecture or scope in `decision.md`.

## Governance

This constitution supersedes other development practices where they conflict. Amendments MUST
be made through the `/speckit.constitution` workflow, documented with a version bump, and
recorded in the Sync Impact Report comment at the top of this file (removed before commit).

Versioning follows semantic versioning: MAJOR for backward-incompatible removals or
redefinitions of principles, MINOR for new principles or sections or material expansion of
guidance, and PATCH for clarifications and wording fixes.

Every milestone review MUST verify compliance with all six Core Principles. A milestone that
fails the quality gate (`lint`, `format:check`, `typecheck`, `test`), lacks tests, scrapes a
prohibited source, or skips the explanation and confirmation steps MUST NOT be marked complete.

**Version**: 1.0.0 | **Ratified**: 2026-12-29 | **Last Amended**: 2026-12-29
