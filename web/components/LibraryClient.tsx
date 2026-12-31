'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { formatDateTime, formatMirrorHost } from '@/lib/format';
import type { LibraryBook, LibraryResponse } from '@/lib/types';

const PAGE_SIZE = 20;

export function LibraryClient() {
  const [items, setItems] = useState<LibraryBook[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (nextPage: number) => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch<LibraryResponse>(
        `/library/books?page=${nextPage}&pageSize=${PAGE_SIZE}`,
      );
      setItems(response.items);
      setTotal(response.total);
      setPage(response.page);
    } catch (caught) {
      setError((caught as Error).message || 'Could not load your library.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const response = await apiFetch<LibraryResponse>(
          `/library/books?page=1&pageSize=${PAGE_SIZE}`,
        );
        if (!cancelled) {
          setItems(response.items);
          setTotal(response.total);
          setPage(response.page);
        }
      } catch (caught) {
        if (!cancelled) {
          setError((caught as Error).message || 'Could not load your library.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
      <div className="max-w-2xl">
        <h1 className="font-serif text-4xl leading-tight text-spine-dark sm:text-5xl">Library</h1>
        <p className="mt-3 text-base leading-7 text-ink-soft">
          Books you have imported from Project Gutenberg, kept on this machine.
        </p>
      </div>

      <section className="mt-8" aria-label="Library books" aria-live="polite">
        {loading && <p className="text-sm text-ink-soft">Loading library…</p>}

        {!loading && error && (
          <div role="alert" className="border-l-2 border-alert pl-4">
            <p className="text-sm text-alert">{error}</p>
            <button
              type="button"
              onClick={() => void load(page)}
              className="mt-2 text-sm font-medium text-spine-dark underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && total === 0 && (
          <div className="border-y border-rule py-10">
            <p className="font-serif text-2xl text-ink">Your library is empty.</p>
            <p className="mt-2 text-sm leading-6 text-ink-soft">
              <Link
                href="/search"
                className="font-medium text-spine-dark underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
              >
                Find a book in Search
              </Link>{' '}
              and import it to start your shelf.
            </p>
          </div>
        )}

        {!loading && !error && total > 0 && (
          <>
            <ul className="divide-y divide-rule border-y border-rule">
              {items.map((book) => (
                <li
                  key={book.id}
                  className="grid gap-3 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
                >
                  <div>
                    <h2 className="font-serif text-xl leading-snug text-ink">{book.title}</h2>
                    <p className="mt-1 text-sm text-ink-soft">
                      {book.authors.length > 0 ? book.authors.join('; ') : 'Unknown author'}
                      {book.language ? ` · ${book.language}` : ''}
                    </p>
                    <p className="mt-2 text-xs leading-5 text-ink-soft">
                      Imported {formatDateTime(book.importedAt)} from{' '}
                      {formatMirrorHost(book.sourceMirror)}
                    </p>
                  </div>
                  <span className="justify-self-start border border-spine px-2.5 py-1 text-xs font-medium text-spine-dark sm:justify-self-end">
                    {book.format === 'epub' ? 'EPUB' : 'TXT'}
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-soft">
              <p>
                Page {page} of {pages}, {total} books
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void load(page - 1)}
                  disabled={page <= 1 || loading}
                  className="border border-rule px-3 py-1.5 font-medium text-ink transition-colors hover:border-spine hover:text-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => void load(page + 1)}
                  disabled={page >= pages || loading}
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
