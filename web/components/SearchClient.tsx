'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ImportButton } from '@/components/ImportButton';
import { apiFetch } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { CatalogStatus, LibraryBook, SearchResponse, SearchResultItem } from '@/lib/types';

const PAGE_SIZE = 20;

export function SearchClient() {
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<SearchResultItem[]>([]);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [catalog, setCatalog] = useState<CatalogStatus | null>(null);
  const [catalogStatusError, setCatalogStatusError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const loadCatalogStatus = useCallback(async () => {
    try {
      const status = await apiFetch<CatalogStatus>('/gutenberg/catalog');
      setCatalog(status);
      setCatalogStatusError(null);
    } catch {
      setCatalogStatusError('Could not load catalog status.');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const status = await apiFetch<CatalogStatus>('/gutenberg/catalog');
        if (!cancelled) {
          setCatalog(status);
          setCatalogStatusError(null);
        }
      } catch {
        if (!cancelled) {
          setCatalogStatusError('Could not load catalog status.');
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const runSearch = useCallback(async (searchText: string, nextPage: number) => {
    setSearching(true);
    setSearchError(null);
    setImportNotice(null);

    try {
      const params = new URLSearchParams({
        q: searchText,
        page: String(nextPage),
        pageSize: String(PAGE_SIZE),
      });
      const response = await apiFetch<SearchResponse>(`/gutenberg/search?${params.toString()}`);
      setItems(response.items);
      setTotal(response.total);
      setPage(response.page);
      setSubmittedQuery(searchText);
      setCatalogUnavailable(false);
      setHasSearched(true);
    } catch (caught) {
      const error = caught as Error & { code?: string };
      if (error.code === 'CATALOG_UNAVAILABLE') {
        setCatalogUnavailable(true);
        setItems([]);
        setTotal(0);
        setSubmittedQuery(searchText);
        setHasSearched(true);
      } else {
        setSearchError(error.message || 'Search failed. Try again.');
      }
    } finally {
      setSearching(false);
    }
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setPrompt('Enter a title or author to search.');
      return;
    }
    setPrompt(null);
    setPage(1);
    void runSearch(trimmed, 1);
  }

  function goToPage(nextPage: number) {
    if (!submittedQuery || searching) {
      return;
    }
    void runSearch(submittedQuery, nextPage);
  }

  async function handleRefresh() {
    setRefreshing(true);
    setRefreshError(null);

    try {
      await apiFetch<{ updatedAt: string; bookCount: number }>('/gutenberg/catalog/refresh', {
        method: 'POST',
      });
      await loadCatalogStatus();
      setCatalogUnavailable(false);
      if (submittedQuery) {
        void runSearch(submittedQuery, page);
      }
    } catch (caught) {
      const error = caught as Error & { code?: string };
      setRefreshError(error.message || 'Could not refresh the catalog.');
    } finally {
      setRefreshing(false);
    }
  }

  function handleImported(book: LibraryBook) {
    setItems((current) =>
      current.map((item) =>
        item.gutenbergId === book.gutenbergId
          ? { ...item, inLibrary: true, libraryBookId: book.id }
          : item,
      ),
    );
    setImportNotice(`Added to your library: ${book.title}`);
  }

  function handleAlreadyInLibrary(gutenbergId: number) {
    setItems((current) =>
      current.map((item) =>
        item.gutenbergId === gutenbergId ? { ...item, inLibrary: true } : item,
      ),
    );
    setImportNotice('This book is already in your library.');
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const outOfRange = hasSearched && total > 0 && page > pages && items.length === 0;
  const catalogLoading = catalog?.loading === true || (catalog === null && !catalogStatusError);
  const catalogDate = catalog?.updatedAt ? formatDateTime(catalog.updatedAt) : null;

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
      <div className="max-w-2xl">
        <h1 className="font-serif text-4xl leading-tight text-spine-dark sm:text-5xl">
          Find a book
        </h1>
        <p className="mt-3 text-base leading-7 text-ink-soft">
          Search Project Gutenberg by title or author, then keep what you want on your own shelf.
        </p>
      </div>

      <section className="mt-8 border-y border-rule py-6" aria-label="Catalog search">
        <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="search-query" className="block text-sm font-medium text-ink">
              Search by title or author
            </label>
            <input
              id="search-query"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Pride and Prejudice, Austen…"
              className="mt-2 w-full border border-rule bg-white/60 px-3 py-2 text-base text-ink placeholder:text-ink-soft/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="border border-spine bg-spine px-5 py-2 text-sm font-medium text-paper transition-colors hover:bg-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-wait disabled:opacity-70"
          >
            {searching ? 'Searching…' : 'Search'}
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-soft">
          <p aria-live="polite">
            {catalogStatusError
              ? catalogStatusError
              : catalogLoading
                ? 'Loading catalog…'
                : catalog?.loaded && catalogDate
                  ? `Catalog last updated: ${catalogDate}`
                  : 'Catalog not available yet.'}
          </p>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing || catalog?.loading === true}
            className="border border-spine px-3 py-1.5 text-sm font-medium text-spine-dark transition-colors hover:bg-spine hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-wait disabled:opacity-60"
          >
            {refreshing ? 'Refreshing…' : 'Refresh catalog'}
          </button>
        </div>

        {(refreshError || (catalog?.lastError && !catalog.loaded)) && (
          <div
            role="alert"
            className="mt-3 border-l-2 border-alert bg-white/50 px-3 py-2 text-sm text-alert"
          >
            <p>{refreshError ?? 'Could not load the catalog. Use Refresh catalog to try again.'}</p>
          </div>
        )}
      </section>

      <section className="mt-8" aria-label="Search results" aria-live="polite">
        {prompt && (
          <p role="status" className="text-sm text-plum">
            {prompt}
          </p>
        )}

        {searching && <p className="text-sm text-ink-soft">Searching…</p>}

        {searchError && !searching && (
          <div role="alert" className="border-l-2 border-alert pl-4">
            <p className="text-sm text-alert">{searchError}</p>
            {submittedQuery && (
              <button
                type="button"
                onClick={() => void runSearch(submittedQuery, page)}
                className="mt-2 text-sm font-medium text-spine-dark underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
              >
                Try again
              </button>
            )}
          </div>
        )}

        {catalogUnavailable && !searching && (
          <p role="status" className="text-sm text-ink-soft">
            Catalog not available yet. Use Refresh catalog to load it.
          </p>
        )}

        {importNotice && (
          <p role="status" className="mb-4 border-l-2 border-spine pl-3 text-sm text-spine-dark">
            {importNotice}
          </p>
        )}

        {hasSearched && !searching && !searchError && !catalogUnavailable && total === 0 && (
          <p role="status" className="font-serif text-2xl text-ink-soft">
            No books found
          </p>
        )}

        {outOfRange && !searching && !searchError && !catalogUnavailable && (
          <div role="status" className="border-l-2 border-rule pl-4">
            <p className="font-serif text-2xl text-ink-soft">No books on this page.</p>
            <button
              type="button"
              onClick={() => goToPage(1)}
              className="mt-2 text-sm font-medium text-spine-dark underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
            >
              Back to page 1
            </button>
          </div>
        )}

        {hasSearched && !searching && !searchError && !catalogUnavailable && items.length > 0 && (
          <>
            <ul className="divide-y divide-rule border-y border-rule">
              {items.map((item) => (
                <li
                  key={item.gutenbergId}
                  className="grid gap-3 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                >
                  <div>
                    <h2 className="font-serif text-xl leading-snug text-ink">{item.title}</h2>
                    <p className="mt-1 text-sm text-ink-soft">
                      {item.authors.length > 0 ? item.authors.join('; ') : 'Unknown author'}
                      {item.language ? ` · ${item.language}` : ''}
                    </p>
                  </div>
                  <div className="sm:justify-self-end">
                    {item.inLibrary ? (
                      <span className="inline-block border border-rule px-3 py-1 text-sm text-ink-soft">
                        In your library
                      </span>
                    ) : (
                      <ImportButton
                        gutenbergId={item.gutenbergId}
                        onImported={handleImported}
                        onAlreadyInLibrary={handleAlreadyInLibrary}
                      />
                    )}
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-soft">
              <p>
                Page {page} of {pages}, {total} results
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => goToPage(page - 1)}
                  disabled={page <= 1 || searching}
                  className="border border-rule px-3 py-1.5 font-medium text-ink transition-colors hover:border-spine hover:text-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => goToPage(page + 1)}
                  disabled={page >= pages || searching}
                  className="border border-rule px-3 py-1.5 font-medium text-ink transition-colors hover:border-spine hover:text-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
