import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LibraryClient } from '../components/LibraryClient';

type Handler = (url: string, init?: RequestInit) => Promise<Response> | Response;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockFetch(handler: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    return handler(String(input), init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function book(overrides: Record<string, unknown> = {}) {
  return {
    id: 'book-1',
    gutenbergId: 1342,
    title: 'Pride and Prejudice',
    authors: ['Austen, Jane, 1775-1817'],
    language: 'en',
    format: 'epub',
    sourceMirror: 'https://gutenberg.pglaf.org',
    importedAt: '2026-12-31T10:05:00.000Z',
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LibraryClient', () => {
  it('shows an empty state with a link to Search', async () => {
    mockFetch((url) => {
      if (url.startsWith('/api/library/books')) {
        return jsonResponse({ items: [], total: 0, page: 1, pageSize: 20 });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<LibraryClient />);

    expect(await screen.findByText('Your library is empty.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Find a book in Search' })).toHaveAttribute(
      'href',
      '/search',
    );
  });

  it('lists books with format badge, import date, and source host', async () => {
    mockFetch((url) => {
      if (url.startsWith('/api/library/books')) {
        return jsonResponse({
          items: [
            book(),
            book({
              id: 'book-2',
              gutenbergId: 1343,
              title: 'Emma',
              format: 'txt',
            }),
          ],
          total: 2,
          page: 1,
          pageSize: 20,
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<LibraryClient />);

    expect(await screen.findByText('Pride and Prejudice')).toBeInTheDocument();
    expect(screen.getByText('Emma')).toBeInTheDocument();
    expect(screen.getAllByText('EPUB')).toHaveLength(1);
    expect(screen.getByText('TXT')).toBeInTheDocument();
    expect(screen.getAllByText(/gutenberg\.pglaf\.org/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Imported /).length).toBe(2);
  });

  it('paginates and disables controls at the boundaries', async () => {
    mockFetch((url) => {
      if (url.startsWith('/api/library/books')) {
        const page = Number(new URL(url, 'http://localhost').searchParams.get('page'));
        return jsonResponse({
          items: [
            book({
              id: `book-${page}`,
              title: page === 1 ? 'First Page Book' : 'Second Page Book',
            }),
          ],
          total: 25,
          page,
          pageSize: 20,
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<LibraryClient />);
    await screen.findByText('First Page Book');
    expect(screen.getByText('Page 1 of 2, 25 books')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Second Page Book')).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 2, 25 books')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('shows an error banner and recovers on retry', async () => {
    let firstAttempt = true;
    mockFetch((url) => {
      if (url.startsWith('/api/library/books')) {
        if (firstAttempt) {
          firstAttempt = false;
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Library unavailable.' } },
            500,
          );
        }
        return jsonResponse({ items: [book()], total: 1, page: 1, pageSize: 20 });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<LibraryClient />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Library unavailable.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Pride and Prejudice')).toBeInTheDocument();
  });
});
