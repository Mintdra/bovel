# Phase 1 Data Model: App Startup and Gutenberg Search & Import (M0–M1)

## Overview

PostgreSQL 17 holds the default local user, the Gutenberg catalog snapshot metadata and rows,
and imported library book metadata. Raw book files live under `DATA_DIR/books/{user_id}/{book_id}/`
(`DATA_DIR=/app/data`, bind-mounted from `./data`). M2 will add chapter rows and reading progress;
M3 will add credentials/sessions; neither is created in M0–M1.

## Entities

### User (`users`) — M0

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | Seeded default user: `00000000-0000-4000-8000-000000000001` |
| `display_name` | `text` | NOT NULL | `'Local Reader'` for seeded user |
| `is_default` | `boolean` | NOT NULL DEFAULT false | True only for seeded local user; M3 disables after claim |
| `disabled_at` | `timestamptz` | NULL | Reserved for M3; NULL in M0–M1 |
| `created_at` | `timestamptz` | NOT NULL DEFAULT now() | |

Seed (idempotent, in `001_users.sql`): insert default user with `ON CONFLICT (id) DO NOTHING`.
M0–M1 resolve the current user as the single `is_default = true AND disabled_at IS NULL` row; no
login.

### Migration history (`schema_migrations`) — M0

| Field | Type | Constraints |
|---|---|---|
| `id` | `text` | PK (migration filename, e.g. `001_users.sql`) |
| `applied_at` | `timestamptz` | NOT NULL DEFAULT now() |

### Gutenberg catalog entry (`gutenberg_catalog`) — M1

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `gutenberg_id` | `integer` | PK, > 0 | From CSV `Text#` |
| `title` | `text` | NOT NULL | From `Title`, trimmed/whitespace-normalized |
| `authors` | `text` | NOT NULL DEFAULT `''` | Raw `Authors` column (`;`-separated); API splits to array |
| `language` | `text` | NOT NULL DEFAULT `''` | From `Language` |
| `subjects` | `text` | NOT NULL DEFAULT `''` | From `Subjects` |
| `bookshelves` | `text` | NOT NULL DEFAULT `''` | From `Bookshelves` |
| `issued` | `text` | NULL | From `Issued` (kept as text, e.g. `1971-12-01`) |

- Only CSV rows with `Type = 'Text'` are stored. Empty `Text#`, non-numeric IDs, or rows missing
  `Title` are skipped and counted in the import log.
- Indexes: `GIN (title gin_trgm_ops)`, `GIN (authors gin_trgm_ops)` after
  `CREATE EXTENSION IF NOT EXISTS pg_trgm`.
- Whether an EPUB or TXT file is available is checked at import time (EPUB preferred, TXT
  fallback) by probing the mirror; formats are not stored in `gutenberg_catalog` (the CSV has no
  format column).

### Catalog snapshot metadata (`catalog_meta`) — M1

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `integer` | PK, CHECK (id = 1) | Singleton row |
| `updated_at` | `timestamptz` | NOT NULL | Set to transaction commit time on successful load/refresh |
| `book_count` | `integer` | NOT NULL, >= 0 | Rows loaded in the active snapshot |

- **Availability rule**: if no `catalog_meta` row exists, the catalog is "not available" (search
  → `503 CATALOG_UNAVAILABLE`).
- **Refresh rule**: a refresh replaces all `gutenberg_catalog` rows and updates `catalog_meta`
  inside a single transaction. On any error the transaction rolls back, so the old rows and
  `updated_at` remain active and search keeps working.
- `refreshing` and `loading` are process-level in-memory states exposed by the API, not DB
  columns.

### Library book (`books`) — M1

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK DEFAULT gen_random_uuid() | |
| `user_id` | `uuid` | NOT NULL REFERENCES `users(id)` | Always default user in M1 |
| `gutenberg_id` | `integer` | NOT NULL | No FK to catalog (catalog rows are replaced on refresh); snapshot fields below |
| `title` | `text` | NOT NULL | Snapshot from catalog at import time |
| `authors` | `text` | NOT NULL DEFAULT `''` | Snapshot from catalog |
| `language` | `text` | NOT NULL DEFAULT `''` | Snapshot from catalog |
| `format` | `text` | NOT NULL CHECK (format IN ('epub','txt')) | Preferred EPUB, fallback TXT |
| `source_mirror` | `text` | NOT NULL | Mirror base URL that served the file |
| `file_path` | `text` | NOT NULL | Relative to `DATA_DIR`, e.g. `books/{user_id}/{book_id}/source.epub` |
| `imported_at` | `timestamptz` | NOT NULL DEFAULT now() | |

- **Uniqueness**: `UNIQUE (user_id, gutenberg_id)` guarantees one library entry per Gutenberg book
  per user, even under concurrent import requests.
- **Index**: `(user_id, imported_at DESC)` for library listing.
- **File layout**: `DATA_DIR/books/{user_id}/{book_id}/source.{epub|txt}`; written to
  `DATA_DIR/tmp/` first and renamed into place. On any failure, temp files and the created book
  row (if any) are removed.
- **M2 readiness**: `file_path` + `format` + `gutenberg_id` + snapshot metadata are sufficient for
  M2 to parse chapters from the stored file without any network access.

## Relationships

```text
users 1───* books        (user_id)
gutenberg_catalog        (read-only snapshot; books.gutenberg_id mirrors it but is not a FK)
catalog_meta (singleton) (describes the active gutenberg_catalog snapshot)
```

## State & Lifecycle

### Catalog
- `unavailable` (no `catalog_meta` row) → initial load starts at API startup (only if unavailable)
  → `loading` → `available` (`updated_at`, `book_count` set).
- Initial/refresh failure: remains `unavailable` (with `lastError`) or keeps previous `available`
  snapshot (with `lastError`), respectively.
- `available` → user triggers refresh → `refreshing` → success: `available` with new
  `updated_at`; failure: previous snapshot unchanged, `lastError` set.
- Only one refresh may run at a time; a concurrent request is rejected with `409
  REFRESH_IN_PROGRESS`.

### Book import
- `not in library` → validate catalog entry → download preferred format from mirrors → write temp
  file → insert `books` row → move file into place → `in library`.
- Failure at any step → no `books` row, no leftover file; user may retry.
- Duplicate attempt (already `in library` or race lost on unique constraint) → `409
  ALREADY_IN_LIBRARY` with existing `bookId`; exactly one row remains.

## Validation Rules (mapped to spec requirements)

- `q` (search): trimmed, non-empty, max 200 chars; missing/blank → `400 VALIDATION_ERROR`
  (UI prevents blank submission and shows prompt per FR-009).
- `page`: integer ≥ 1 (default 1); `pageSize`: integer 1–20 (default 20); invalid → `400
  VALIDATION_ERROR`. `page > lastPage` returns `items: []` with real `total` (FR/edge cases).
- `gutenbergId` (import): integer ≥ 1; invalid body → `400 VALIDATION_ERROR`; ID not in catalog →
  `404 BOOK_NOT_FOUND`.
- File writes use relative paths under `DATA_DIR` only (no user-controlled path segments beyond
  validated UUID and generated book ID).
