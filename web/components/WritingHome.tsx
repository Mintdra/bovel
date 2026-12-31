'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '@/lib/api';
import type { WritingBook } from '@/lib/types';

export function WritingHome() {
  const [books, setBooks] = useState<WritingBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const response = await apiFetch<{ items: WritingBook[] }>('/writing/books');
      setBooks(response.items);
    } catch (caught) {
      setError((caught as Error).message || 'Could not load your writing.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const response = await apiFetch<{ items: WritingBook[] }>('/writing/books');
        if (active) {
          setBooks(response.items);
        }
      } catch (caught) {
        if (active) {
          setError((caught as Error).message || 'Could not load your writing.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setCreateError('Enter a book title.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const book = await apiFetch<WritingBook>('/writing/books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed }),
      });
      window.location.assign(new URL(`/write/${book.id}`, window.location.origin).toString());
    } catch (caught) {
      setCreateError((caught as Error).message || 'Could not create this book.');
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(book: WritingBook) {
    if (!window.confirm(`Delete "${book.title}" and all its chapters?`)) {
      return;
    }
    setDeletingId(book.id);
    setError(null);
    setNotice(null);
    try {
      await apiFetch<void>(`/writing/books/${book.id}`, { method: 'DELETE' });
      setNotice(`Removed ${book.title}.`);
      await load();
    } catch (caught) {
      setError((caught as Error).message || 'Could not delete this book.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
      <div className="max-w-2xl">
        <p className="font-serif text-xl italic text-plum">Your drafts, kept private.</p>
        <h1 className="mt-2 font-serif text-4xl leading-tight text-spine-dark sm:text-5xl">
          Writing
        </h1>
        <p className="mt-3 text-base leading-7 text-ink-soft">
          Start a new book or pick up a draft. Nothing here is public.
        </p>
      </div>

      <section className="mt-8 border-y border-rule py-6" aria-label="Create a book">
        <form onSubmit={handleCreate} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="new-book-title" className="block text-sm font-medium text-ink">
              New book title
            </label>
            <input
              id="new-book-title"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Untitled novel"
              className="mt-2 w-full border border-rule bg-white/60 px-3 py-2 text-base text-ink placeholder:text-ink-soft/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="border border-spine bg-spine px-5 py-2 text-sm font-medium text-paper transition-colors hover:bg-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-wait disabled:opacity-70"
          >
            {creating ? 'Creating…' : 'Start writing'}
          </button>
        </form>
        {createError && (
          <p role="alert" className="mt-3 border-l-2 border-alert pl-3 text-sm text-alert">
            {createError}
          </p>
        )}
      </section>

      {notice && (
        <p role="status" className="mt-5 border-l-2 border-spine pl-3 text-sm text-spine-dark">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-5 border-l-2 border-alert pl-3 text-sm text-alert">
          {error}
        </p>
      )}

      <section className="mt-6" aria-label="Your books" aria-live="polite">
        {loading && <p className="text-sm text-ink-soft">Loading your books…</p>}

        {!loading && !error && books.length === 0 && (
          <div className="border-y border-rule py-10">
            <p className="font-serif text-2xl text-ink">No drafts yet.</p>
            <p className="mt-2 text-sm leading-6 text-ink-soft">
              Name a book above to open your first blank page.
            </p>
          </div>
        )}

        {!loading && books.length > 0 && (
          <ul className="divide-y divide-rule border-y border-rule">
            {books.map((book) => (
              <li
                key={book.id}
                className="grid gap-3 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
              >
                <div>
                  <h2 className="font-serif text-xl leading-snug text-ink">{book.title}</h2>
                  <p className="mt-1 text-sm text-ink-soft">
                    {book.chapterCount} {book.chapterCount === 1 ? 'chapter' : 'chapters'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-self-end">
                  <Link
                    href={`/write/${book.id}`}
                    className="border border-spine bg-spine px-3 py-1.5 text-sm font-medium text-paper transition-colors hover:bg-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
                  >
                    Open editor
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleDelete(book)}
                    disabled={deletingId === book.id}
                    className="border border-rule px-3 py-1.5 text-sm font-medium text-ink-soft transition-colors hover:border-alert hover:text-alert focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-wait disabled:opacity-40"
                  >
                    {deletingId === book.id ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
