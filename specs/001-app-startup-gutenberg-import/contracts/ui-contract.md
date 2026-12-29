# UI Contract: M0 Landing, M1 Search & Library

All pages are browser pages served by `web/` at `http://localhost:3000`. Browser requests to the
API use same-origin `/api/...` (rewritten to the API service). UI copy below is the expected
wording unless tests assert otherwise.

## Shared navigation (added in M1)

- Header visible on every page: **Bovel** home link (`/`), **Search** (`/search`), **Library**
  (`/library`).

## `/` — Landing / status page (M0)

| State | When | What the user sees |
|---|---|---|
| Loading | Request to `/api/ready` or `/api/me` in progress | Page shell with "Checking app status…" |
| Ready | `/api/ready` returns `200 { status: "ready" }` AND `/api/me` returns `200` | App name, badge "Running — ready", current local user display name, links to Search and Library (M1) |
| Not ready | `/api/ready` returns `503` | App name, badge "Not ready", short reason (e.g. "Database unavailable"), hint to check that the app is fully started, no false success |
| API unreachable | Fetch to `/api/ready` or `/api/me` fails/network error | App name, badge "Not ready", message "Cannot reach the app service", hint to check that the app is running |

The page has no forms or inputs in M0.

## `/search` — Gutenberg search (M1)

### Controls
- Search input labelled "Search by title or author" + "Search" submit button (explicit submit via
  button or Enter; no live search per keystroke).
- "Refresh catalog" button. Disabled while `loading` or `refreshing`; shows "Refreshing…" while a
  refresh is in progress.
- Catalog status line: "Catalog last updated: <local date/time>" when loaded, or "Catalog not
  available yet" when no snapshot exists, or "Loading catalog…" while initial load runs.
- If `lastError` is present, an inline error banner with the message and, if catalog is
  unavailable, a retry action (Refresh catalog).

### Search states

| Trigger | Behaviour / what the user sees |
|---|---|
| Empty or whitespace-only submit | No request sent; inline message "Enter a title or author to search." |
| Request in progress | Results area shows "Searching…" |
| Results returned | List of ≤ 20 books per page; each row shows title, author(s) (or "Unknown author"), language code, and either an **Import** button or an "In your library" marker. Below: "Page X of Y — N results" and Previous/Next buttons (disabled at boundaries). |
| No matches (`total = 0`) | "No books found" message; query text stays in the input; no error styling |
| Catalog unavailable (`503 CATALOG_UNAVAILABLE`) | "Catalog not available yet — use Refresh catalog to load it." message |
| Out-of-range page | Empty-state message with a link/button back to page 1 |
| Other API error | Error banner with message and a retry option |

### Import action (per result row)
- Clicking **Import** disables the button for that row and shows "Importing…".
- On `201`: success message "Added to your library: <title>", row changes to "In your library"
  marker.
- On `409 ALREADY_IN_LIBRARY`: row changes to "In your library" marker and info message "This
  book is already in your library."
- On `502 DOWNLOAD_FAILED` / other error: row shows error text (e.g. "Could not download this
  book. Try again.") and the **Import** button becomes available again for retry.
- While refreshing catalog, search remains usable; a concurrent refresh attempt (409
  `REFRESH_IN_PROGRESS`) shows "A catalog refresh is already in progress."

### Refresh catalog
- Clicking sends `POST /api/gutenberg/catalog/refresh`.
- While request is pending: button disabled, label "Refreshing…", status line indicates refresh in
  progress.
- On success: catalog status line updates with the new last-updated time and book count; results
  can be re-searched.
- On failure (`502 CATALOG_REFRESH_FAILED`): error banner "Could not refresh the catalog. Existing
  catalog is still available."; last-updated time stays as before; search still works.

## `/library` — Library (M1)

| State | What the user sees |
|---|---|
| Loading | "Loading library…" |
| Empty (`total = 0`) | "Your library is empty." with a link to Search |
| With books | Paginated list (20 per page) newest first; each row shows title, author(s), language, format badge (`EPUB` / `TXT`), import date (local), and source mirror host. Pagination controls same as search. |
| API error | Error banner with retry |

Library entries are not clickable for reading in M1 (reading is M2).

## Accessibility basics

- Every input has a visible label; buttons are real `<button>` elements; status/error messages
  are announced in a live region (`role="status"` / `role="alert"`).
- Keyboard-only flow works: tab to search input, type, press Enter; tab to Import and press Enter.
