'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import type { LibraryBook } from '@/lib/types';

interface ImportButtonProps {
  gutenbergId: number;
  onImported: (book: LibraryBook) => void;
  onAlreadyInLibrary: (gutenbergId: number) => void;
}

export function ImportButton({ gutenbergId, onImported, onAlreadyInLibrary }: ImportButtonProps) {
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setImporting(true);
    setError(null);

    try {
      const book = await apiFetch<LibraryBook>('/library/books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gutenbergId }),
      });
      onImported(book);
    } catch (caught) {
      const apiError = caught as Error & { code?: string };
      if (apiError.code === 'ALREADY_IN_LIBRARY') {
        onAlreadyInLibrary(gutenbergId);
      } else {
        setError('Could not download this book. Try again.');
        setImporting(false);
      }
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={importing}
        className="border border-spine bg-spine px-4 py-1.5 text-sm font-medium text-paper transition-colors hover:bg-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-wait disabled:opacity-70"
      >
        {importing ? 'Importing…' : 'Import'}
      </button>
      {error && (
        <p role="alert" className="text-xs leading-5 text-alert">
          {error}
        </p>
      )}
    </div>
  );
}
