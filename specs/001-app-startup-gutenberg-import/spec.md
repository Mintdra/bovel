# Feature Specification: App Startup and Gutenberg Search & Import (M0–M1)

**Feature Branch**: `001-app-startup-gutenberg-import`

**Created**: 2026-12-29

**Status**: Draft

**Input**: User description: "Read @decision.md. Write the spec for M0 and M1 only.
- M0: the app starts, and a landing page shows it is running.
- M1: I can search Gutenberg books by title or author (20 per page), import one with one click, and see it in my library. Importing the same book twice does not create a duplicate.
Describe what the user can do, why, and how we know it works. Include error cases (no results, failed download). Imported books must be readable later in M2. Reading, uploads, login and the writing editor are out of scope for this spec. No tech choices here. Ask me if something is missing."

## Clarifications

### Session 2026-12-29

- Q: In M1, how should the user be able to refresh the Gutenberg catalog when it is out of date? → A: Option A — the catalog loads automatically when empty at startup, plus a visible "Refresh catalog" button on the search page that shows progress while running and the last-updated time. A failed refresh keeps the old catalog so search still works, and two refreshes cannot run at once.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - App starts and shows it is running (Priority: P1)

As the person running the app locally, I start it and open a landing page that clearly tells me it is up and ready to use (or clearly tells me it is not ready yet).

**Why this priority**: Nothing else can be used until the app starts and the user has a trustworthy sign that it is working. This is milestone M0 and the foundation for every later milestone.

**Independent Test**: Start the app from a stopped state and open the landing page; confirm it reports a running/ready state. Then make a required part unavailable and confirm the landing page reports a not-ready state instead of a false success.

**Acceptance Scenarios**:

1. **Given** the app is stopped, **When** the user starts it and opens the landing page, **Then** the page loads and clearly states that the app is running and ready.
2. **Given** the landing page is open and the app is ready, **When** the user reloads the page, **Then** it still shows the running/ready state.
3. **Given** the app is started but one of its required parts cannot be reached, **When** the user opens the landing page, **Then** the page clearly states that the app is not ready, without showing a false "running" success.

---

### User Story 2 - Search Gutenberg books by title or author (Priority: P1)

As a reader, I type part of a book title or an author's name and see matching Project Gutenberg books, 20 per page, with title and author, so I can decide which book to import.

**Why this priority**: Finding a book is the first half of the M1 goal and the entry point to building a personal library.

**Independent Test**: With the Gutenberg catalog available, search by a known title and by a known author; verify matches appear with title and author, never more than 20 per page, and that page navigation reaches later matches. Search for a nonsense term and verify the no-results message. Submit an empty search and verify the prompt to enter a term. Trigger a catalog refresh, attempt a second refresh while it runs, and simulate a failed refresh; verify the old catalog remains searchable.

**Acceptance Scenarios**:

1. **Given** the Gutenberg catalog is available, **When** the user searches for part of a title (for example "pride prejudice"), **Then** books whose title matches appear, showing title and author.
2. **Given** the catalog is available, **When** the user searches for an author's name (for example "Austen"), **Then** books by that author appear, showing title and author.
3. **Given** a search matches more than 20 books, **When** the user moves to the next page, **Then** the next 20 matching books appear (the final page may hold fewer), and the user can return to the previous page.
4. **Given** a search matches nothing, **When** the user submits it, **Then** the page shows a clear "No books found" message, keeps the searched text visible, and shows no error state.
5. **Given** the search box is empty or contains only spaces, **When** the user submits it, **Then** no search runs and the page prompts the user to enter a title or author.
6. **Given** a search has results, **When** the user views each result, **Then** the result shows the book's title, author, language, and whether it is already in the library (the Import action is added in US3).
7. **Given** the catalog is loaded and the user is on the search page, **When** the user clicks "Refresh catalog", **Then** the refresh starts, progress is shown while it runs, and on success the last-updated time changes and refreshed books are searchable.
8. **Given** a catalog refresh is already running, **When** the user tries to start another refresh, **Then** the second refresh is blocked (the control is disabled or the attempt is rejected) and a clear message explains that a refresh is already in progress.
9. **Given** a catalog refresh fails, **When** the failure is reported, **Then** the previously loaded catalog stays active, searches still return the same results, the last-updated time is unchanged, and the user sees a clear error message.

---

### User Story 3 - Import a book and see it in the library (Priority: P1)

As a reader, I click Import on one search result and the book is fetched from an official Gutenberg mirror and added to my library, where I can see it. Importing the same book again does not create a second copy.

**Why this priority**: This completes the M1 goal: turning a found book into a book I own in my library.

**Independent Test**: From a search result, click Import once and confirm a success message and the book's appearance in the library. Click Import again for the same book (or import it again from a later search) and confirm the library still contains exactly one copy. Simulate a failed download and confirm the user sees an error, the library is unchanged, and a retry is possible.

**Acceptance Scenarios**:

1. **Given** a search result for a book that is not in the library, **When** the user clicks Import, **Then** the app fetches the book from an official Gutenberg mirror, adds it to the library, and shows a success confirmation.
2. **Given** an import is in progress, **When** the user looks at that search result, **Then** the app indicates that the import is in progress and prevents a second accidental import of the same book.
3. **Given** a book is already in the library, **When** the user views that book in search results, **Then** it is marked as already in the library and the import action is not offered again (or is shown as already imported).
4. **Given** a book is already in the library, **When** the user triggers Import for it again by any route (repeated click, later search, or repeated request), **Then** no duplicate is created and the library still contains exactly one copy of that book.
5. **Given** the library page is opened after a successful import, **When** the page loads, **Then** the imported book appears with its title, author, and import date.
6. **Given** the library page is opened with no imported books, **When** the page loads, **Then** it shows an empty-library message that points the user to search and import books.
7. **Given** the book's download fails (mirror unreachable, missing file, or interrupted transfer), **When** the import is attempted, **Then** the user sees a clear error message, no partial or broken book is added to the library, and the user can try the import again.
8. **Given** the library already contains books, **When** the app is stopped and started again, **Then** all previously imported books are still listed in the library.

---

### User Story 4 - Imported books are kept ready for later reading (Priority: P2)

As a reader, once a book is in my library, the full book content and its identifying details are kept so that the next milestone (M2 reading) can open and display the book without downloading it again.

**Why this priority**: The M1 goal explicitly requires imported books to be readable in M2. If only a title were stored, importing would have to be redone later.

**Independent Test**: Import a book, then inspect the stored library entry (or open it through the app's library record) and confirm the full book text and its format, title, author, language, and Gutenberg identifier are retained and available without contacting the network.

**Acceptance Scenarios**:

1. **Given** a book was successfully imported, **When** its library entry is examined later, **Then** the full book content and its identifying details (Gutenberg identifier, title, author, language, stored format) are present and complete.
2. **Given** an imported book exists in the library and the network is unavailable, **When** the app is restarted, **Then** the book and its stored content are still available in the library without re-downloading.

---

### Edge Cases

- **No results**: the query is valid but matches no catalog book; show a friendly "No books found" message and keep the query text.
- **Empty or whitespace-only query**: do not search; prompt for a title or author.
- **Special characters in the query** (apostrophes, punctuation, accented letters): the search still behaves safely and returns sensible matches (case-insensitive, partial matches).
- **Last page smaller than 20**: the final page shows only the remaining matches, with no blank or duplicate entries.
- **Page navigation at the boundaries**: "Previous" is unavailable on the first page and "Next" is unavailable on the last page; a request for a page beyond the last page shows a clear empty state rather than an error.
- **Download failure** (mirror unreachable, timeout, missing file for the chosen book): show a clear error, leave the library unchanged, and allow retry.
- **Book has only one supported format available**: import the format that is available; if no supported format exists, treat it as a failed import with a clear message.
- **Duplicate import attempts** (double click, opening the same book in two places, or importing again later): exactly one library entry exists for that Gutenberg book.
- **Catalog not yet available**: searching before the catalog has loaded shows a clear "catalog not available yet" message instead of an empty "no results" result.
- **Catalog refresh failure**: the previously loaded catalog stays active and search keeps working; the user sees a clear error and the last-updated time stays unchanged.
- **Overlapping refresh requests**: only one catalog refresh may run at a time; a second attempt while one is running is blocked with a clear message (or a disabled control).
- **Initial catalog load failure**: if no catalog has ever loaded, search shows the catalog-not-available message and offers a way to retry loading it.
- **App restart**: the landing page still reports readiness and the library keeps all previously imported books.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The app MUST start and present a landing page that clearly states whether it is running and ready.
- **FR-002**: The landing page MUST show a running/ready state only when the app can confirm its required parts are reachable; otherwise it MUST show a clear not-ready message.
- **FR-003**: The app MUST operate for a single local user without login in M0 and M1; every imported book belongs to that local user's library.
- **FR-004**: Users MUST be able to search Project Gutenberg books by title or author through a single search input; matching MUST be case-insensitive and allow partial words.
- **FR-005**: Search MUST run against a catalog copy held by the app that is obtained from official Project Gutenberg mirrors, so repeating a search does not require reaching an external service each time.
- **FR-006**: Search results MUST display each book's title and author (and language when available) and MUST show at most 20 books per page.
- **FR-007**: Search results MUST indicate whether each book is already in the library and MUST offer a one-click Import action for books that are not.
- **FR-008**: Search results MUST support moving to the next and previous pages and MUST show the current page position and the total number of matches.
- **FR-009**: Submitting an empty or whitespace-only query MUST NOT run a search and MUST prompt the user to enter a title or author.
- **FR-010**: When a search matches nothing, the app MUST show a clear "No books found" message, keep the query visible, and not show an error state.
- **FR-011**: When the catalog is not available, the app MUST show a clear "catalog not available" message instead of "no results".
- **FR-012**: Clicking Import on a search result MUST fetch the book from an official Project Gutenberg mirror (never directly from gutenberg.org) and add it to the local user's library.
- **FR-013**: Import MUST support plain-text (TXT) and EPUB books; when both are offered, EPUB MUST be preferred and the imported format recorded. If a book offers neither supported format, the import MUST fail with a clear message.
- **FR-014**: While an import is in progress, the app MUST indicate progress and prevent a duplicate import of the same book from the same view.
- **FR-015**: Importing a book that is already in the library MUST NOT create a duplicate library entry; the library MUST always contain at most one entry per Gutenberg book for the local user.
- **FR-016**: A successful import MUST show a success confirmation and the book MUST appear in the library with at least its title, author, and import date.
- **FR-017**: When a download or import fails, the app MUST show a clear error message, MUST NOT leave a partial or broken book in the library, and MUST allow the user to retry.
- **FR-018**: The library MUST list all imported books for the local user and MUST show an empty-state message pointing to search when there are no books yet.
- **FR-019**: Every imported book MUST be stored persistently with its full content and identifying details (Gutenberg identifier, title, author, language, format) so that M2 can read it without downloading it again.
- **FR-020**: Library contents MUST persist across app restarts.
- **FR-021**: The app MUST NOT scrape gutenberg.org or any webnovel site; all Gutenberg catalog data and book files MUST come from official mirrors.
- **FR-022**: The catalog MUST load automatically at startup when no catalog copy is present, and the search page MUST provide a visible "Refresh catalog" action that shows progress while running and the time the catalog was last updated.
- **FR-023**: If a catalog refresh fails, the app MUST keep the previous catalog available so search continues working, show a clear error message, and keep the last-updated time unchanged.
- **FR-024**: The app MUST allow only one catalog refresh at a time; a second refresh attempt while one is running MUST be blocked and clearly communicated.

### Key Entities *(include if feature involves data)*

- **Local user**: the single default user for M0–M1; owns the library; no login required in this scope.
- **Gutenberg catalog entry**: a book listed in the Project Gutenberg catalog with its Gutenberg identifier, title, author(s), and language; whether an EPUB or TXT file is available is checked at import time (EPUB preferred, TXT fallback). Used for searching and import.
- **Catalog snapshot**: the currently active copy of the Gutenberg catalog together with the time it was last updated; a failed refresh leaves the existing snapshot untouched.
- **Library book**: a Gutenberg book imported by the local user; includes the Gutenberg identifier, title, author, language, stored format, import date, source mirror, and the complete book content retained for later reading. At most one library book exists per Gutenberg identifier for the local user.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After initial setup, starting the app from a stopped state shows the landing page with a running/ready state within 60 seconds, at least 9 out of 10 attempts.
- **SC-002**: When a required part of the app is unavailable, the landing page shows a not-ready message 100% of the time rather than a false ready state.
- **SC-003**: A title or author search on a loaded catalog shows the first page of results within 2 seconds, at least 9 out of 10 attempts.
- **SC-004**: Every search results page displays no more than 20 books, and navigation reaches the last page of matches.
- **SC-005**: A user can find a book by author and see it in their library in no more than 3 actions (search, click Import, open library) once the book is found.
- **SC-006**: Triggering Import on a book already in the library 5 times in a row leaves exactly one library entry for that book 100% of the time.
- **SC-007**: A failed import leaves the library unchanged and shows an actionable error message 100% of the time, and a later retry can succeed.
- **SC-008**: A search with no matching books shows a "No books found" message with no error state 100% of the time.
- **SC-009**: After an app restart, 100% of previously imported books remain in the library with their full stored content available without re-downloading.
- **SC-010**: Zero Gutenberg catalog or book requests go directly to gutenberg.org; 100% use official mirrors.
- **SC-011**: Automated tests cover every functional requirement above and all required project quality checks pass before the milestone is presented as done.
- **SC-012**: After a failed catalog refresh, 100% of searches that worked before the refresh continue to return the same results.
- **SC-013**: While a catalog refresh is running, a second refresh attempt is blocked 100% of the time.
- **SC-014**: After a successful catalog refresh, the displayed last-updated time changes 100% of the time.

## Out of Scope

- Reading view, chapter parsing, reading progress, theme/font settings (M2).
- Uploading local files (M2).
- Login, accounts, registration settings, user data migration (M3).
- Writing editor and authoring features (M4).
- Deleting books from the library, notes, bookmarks, highlights.
- Scraping webnovel sites or gutenberg.org.
- HTML book import.

## Assumptions

- The app is a personal, single-user, browser-based local website; no login is required in M0–M1, and a single default local user owns the library from the start.
- One search box covers both title and author matching; matching is case-insensitive and partial (substring) on the catalog metadata.
- When a book is offered in more than one supported format, EPUB is preferred over TXT; both are acceptable for later reading in M2.
- The app keeps its own copy of the Gutenberg catalog loaded from an official mirror; it loads automatically at startup when missing, and a visible "Refresh catalog" button on the search page lets the user update it. Search works from that local copy, while imports and catalog refreshes need network access to official mirrors. A failed refresh keeps the last working catalog, and only one refresh runs at a time.
- The default page size is 20 results, with previous/next navigation, current page position, and total match count shown.
- Out-of-range page requests (for example, a page past the last one) show a clear empty state rather than an error.
- Imported books retain complete content and metadata so that M2 can open them without re-downloading; reading them is not part of this spec.
- Basic network availability is assumed for catalog refresh and book imports; failures are handled with clear messages and retry as described above.
- Project Gutenberg's official mirror addresses are treated as the only allowed sources for catalog data and book files.
