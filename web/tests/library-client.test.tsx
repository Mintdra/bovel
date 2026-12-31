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

  it('uploads a TXT file and refreshes the library', async () => {
    let uploaded = false;
    const fetchMock = mockFetch(async (url, init) => {
      if (url.startsWith('/api/library/books?') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(
          uploaded
            ? {
                items: [
                  book({
                    source: 'upload',
                    gutenbergId: null,
                    chapterCount: 3,
                    title: 'my-webnovel',
                  }),
                ],
                total: 1,
                page: 1,
                pageSize: 20,
              }
            : { items: [], total: 0, page: 1, pageSize: 20 },
        );
      }
      if (url === '/api/library/upload' && init?.method === 'POST') {
        uploaded = true;
        return jsonResponse(
          book({ source: 'upload', gutenbergId: null, chapterCount: 3, title: 'my-webnovel' }),
          201,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<LibraryClient />);
    await screen.findByText('Your library is empty.');

    const file = new File(['Chapter 1\nHello world from my story.'], 'my-webnovel.txt', {
      type: 'text/plain',
    });
    fireEvent.change(screen.getByLabelText(/Upload a book \(TXT or EPUB/), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));

    expect(await screen.findByText('Added to your library: my-webnovel')).toBeInTheDocument();
    expect(await screen.findByText('my-webnovel')).toBeInTheDocument();
    const uploadCall = fetchMock.mock.calls.find(([url]) => String(url) === '/api/library/upload');
    expect(uploadCall).toBeDefined();
  });

  it('rejects a wrong file type before uploading', async () => {
    const fetchMock = mockFetch((url) => {
      if (url.startsWith('/api/library/books')) {
        return jsonResponse({ items: [], total: 0, page: 1, pageSize: 20 });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<LibraryClient />);
    await screen.findByText('Your library is empty.');

    const file = new File(['%PDF'], 'notes.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(/Upload a book \(TXT or EPUB/), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Only TXT and EPUB files are supported.',
    );
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/library/upload')).toBe(false);
  });

  it('shows upload errors from the server', async () => {
    mockFetch((url, init) => {
      if (url.startsWith('/api/library/books')) {
        return jsonResponse({ items: [], total: 0, page: 1, pageSize: 20 });
      }
      if (url === '/api/library/upload' && init?.method === 'POST') {
        return jsonResponse(
          { error: { code: 'FILE_TOO_LARGE', message: 'File is larger than 25 MB.' } },
          413,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<LibraryClient />);
    await screen.findByText('Your library is empty.');
    const file = new File(['small'], 'book.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText(/Upload a book \(TXT or EPUB/), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('File is larger than 25 MB.');
  });

  it('links to the reader and deletes a book', async () => {
    let deleted = false;
    mockFetch((url, init) => {
      if (url.startsWith('/api/library/books?') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(
          deleted
            ? { items: [], total: 0, page: 1, pageSize: 20 }
            : {
                items: [
                  book({
                    progress: {
                      chapterId: 'c1',
                      chapterNumber: 1,
                      chapterTitle: 'Chapter 1',
                      scrollFraction: 0.25,
                      updatedAt: '2026-12-31T10:06:00.000Z',
                    },
                  }),
                ],
                total: 1,
                page: 1,
                pageSize: 20,
              },
        );
      }
      if (url === '/api/library/books/book-1' && init?.method === 'DELETE') {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request: ${url} ${init?.method ?? ''}`);
    });

    render(<LibraryClient />);
    await screen.findByText('Pride and Prejudice');

    expect(screen.getByRole('link', { name: 'Continue reading' })).toHaveAttribute(
      'href',
      '/library/book-1',
    );
    expect(screen.getByText('Last read: Chapter 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Pride and Prejudice' }));
    expect(await screen.findByText('Removed Pride and Prejudice.')).toBeInTheDocument();
    expect(await screen.findByText('Your library is empty.')).toBeInTheDocument();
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
