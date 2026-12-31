'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '@/lib/api';
import { formatDateTime, formatMirrorHost } from '@/lib/format';
import type { LibraryBook, LibraryResponse } from '@/lib/types';

const PAGE_SIZE = 20;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function LibraryClient() {
  const [items, setItems] = useState<LibraryBook[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUploadError(null);
    setUploadNotice(null);

    if (!selectedFile) {
      setUploadError('Choose a TXT or EPUB file to upload.');
      return;
    }
    const lowerName = selectedFile.name.toLowerCase();
    if (!lowerName.endsWith('.txt') && !lowerName.endsWith('.epub')) {
      setUploadError('Only TXT and EPUB files are supported.');
      return;
    }
    if (selectedFile.size > MAX_UPLOAD_BYTES) {
      setUploadError('File is larger than 25 MB.');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      const response = await fetch('/api/library/upload', { method: 'POST', body: formData });
      const body = (await response.json().catch(() => null)) as
        LibraryBook | { error?: { message?: string } } | null;
      if (!response.ok) {
        const message =
          body && 'error' in body && body.error?.message
            ? body.error.message
            : 'Could not upload this book.';
        throw new Error(message);
      }
      const book = body as LibraryBook;
      setUploadNotice(`Added to your library: ${book.title}`);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      await load(1);
    } catch (caught) {
      setUploadError((caught as Error).message || 'Could not upload this book.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(book: LibraryBook) {
    setDeletingId(book.id);
    setDeleteError(null);
    setUploadNotice(null);
    try {
      await apiFetch<undefined>(`/library/books/${book.id}`, { method: 'DELETE' });
      setUploadNotice(`Removed ${book.title}.`);
      const nextPage = items.length === 1 && page > 1 ? page - 1 : page;
      await load(nextPage);
    } catch (caught) {
      setDeleteError((caught as Error).message || 'Could not delete this book.');
    } finally {
      setDeletingId(null);
    }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
      <div className="max-w-2xl">
        <h1 className="font-serif text-4xl leading-tight text-spine-dark sm:text-5xl">Library</h1>
        <p className="mt-3 text-base leading-7 text-ink-soft">
          Books you have imported or uploaded, kept on this machine.
        </p>
      </div>

      <section className="mt-8 border-y border-rule py-6" aria-label="Upload a book">
        <form onSubmit={handleUpload} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="upload-file" className="block text-sm font-medium text-ink">
              Upload a book (TXT or EPUB, up to 25 MB)
            </label>
            <input
              ref={fileInputRef}
              id="upload-file"
              type="file"
              accept=".txt,.epub,text/plain,application/epub+zip"
              onChange={(event) => {
                setSelectedFile(event.target.files?.[0] ?? null);
                setUploadError(null);
                setUploadNotice(null);
              }}
              className="mt-2 block w-full text-sm text-ink-soft file:mr-3 file:border file:border-rule file:bg-white/60 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink hover:file:border-spine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
            />
          </div>
          <button
            type="submit"
            disabled={uploading}
            className="border border-spine bg-spine px-5 py-2 text-sm font-medium text-paper transition-colors hover:bg-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-wait disabled:opacity-70"
          >
            {uploading ? 'Uploading…' : 'Upload'}
          </button>
        </form>
        {uploadError && (
          <p role="alert" className="mt-3 border-l-2 border-alert pl-3 text-sm text-alert">
            {uploadError}
          </p>
        )}
      </section>

      {uploadNotice && (
        <p role="status" className="mt-5 border-l-2 border-spine pl-3 text-sm text-spine-dark">
          {uploadNotice}
        </p>
      )}
      {deleteError && (
        <p role="alert" className="mt-5 border-l-2 border-alert pl-3 text-sm text-alert">
          {deleteError}
        </p>
      )}

      <section className="mt-6" aria-label="Library books" aria-live="polite">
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
              or upload a TXT/EPUB file above to start your shelf.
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
                      {book.source === 'upload'
                        ? 'Uploaded'
                        : `Imported ${formatDateTime(book.importedAt)} from ${formatMirrorHost(book.sourceMirror)}`}
                      {typeof book.chapterCount === 'number' && book.chapterCount > 0
                        ? ` · ${book.chapterCount} chapters`
                        : ''}
                    </p>
                    {book.progress && (
                      <p className="mt-1 text-xs leading-5 text-spine-dark">
                        Last read: {book.progress.chapterTitle}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    <span className="border border-spine px-2.5 py-1 text-xs font-medium text-spine-dark">
                      {book.source === 'authored'
                        ? 'Authored'
                        : book.format === 'epub'
                          ? 'EPUB'
                          : 'TXT'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/library/${book.id}`}
                        className="border border-spine bg-spine px-3 py-1.5 text-sm font-medium text-paper transition-colors hover:bg-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
                      >
                        {book.progress ? 'Continue reading' : 'Read'}
                      </Link>
                      <button
                        type="button"
                        onClick={() => void handleDelete(book)}
                        disabled={deletingId === book.id}
                        aria-label={`Delete ${book.title}`}
                        className="border border-rule px-3 py-1.5 text-sm font-medium text-ink-soft transition-colors hover:border-alert hover:text-alert focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-wait disabled:opacity-40"
                      >
                        {deletingId === book.id ? 'Deleting…' : 'Delete'}
                      </button>
                    </div>
                  </div>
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
