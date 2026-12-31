import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchClient } from '../components/SearchClient';

type Handler = (url: string, init?: RequestInit) => Promise<Response> | Response;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const loadedCatalog = {
  loaded: true,
  loading: false,
  refreshing: false,
  updatedAt: '2026-12-31T10:00:00.000Z',
  bookCount: 45,
  lastError: null,
};

function mockFetch(handler: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    return handler(String(input), init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function searchCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/gutenberg/search'));
}

function submitSearch(text: string) {
  fireEvent.change(screen.getByLabelText('Search by title or author'), {
    target: { value: text },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SearchClient', () => {
  it('prompts on an empty query and sends no search request', async () => {
    const fetchMock = mockFetch((url) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);

    submitSearch('   ');

    expect(await screen.findByText('Enter a title or author to search.')).toBeInTheDocument();
    expect(searchCalls(fetchMock)).toHaveLength(0);
  });

  it('renders results with title, authors, language, and library marker', async () => {
    mockFetch((url) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url.startsWith('/api/gutenberg/search')) {
        return jsonResponse({
          items: [
            {
              gutenbergId: 1342,
              title: 'Pride and Prejudice',
              authors: ['Austen, Jane, 1775-1817'],
              language: 'en',
              inLibrary: true,
              libraryBookId: 'book-1',
            },
            {
              gutenbergId: 1343,
              title: 'Emma',
              authors: ['Austen, Jane, 1775-1817'],
              language: 'en',
              inLibrary: false,
              libraryBookId: null,
            },
          ],
          total: 2,
          page: 1,
          pageSize: 20,
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);
    submitSearch('austen');

    expect(await screen.findByText('Pride and Prejudice')).toBeInTheDocument();
    expect(screen.getByText('Emma')).toBeInTheDocument();
    expect(screen.getAllByText('Austen, Jane, 1775-1817 · en')).toHaveLength(2);
    expect(screen.getByText('In your library')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument();
  });

  it('moves between pages and disables controls at boundaries', async () => {
    mockFetch((url) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url.startsWith('/api/gutenberg/search')) {
        const page = Number(new URL(url, 'http://localhost').searchParams.get('page'));
        return jsonResponse({
          items: [
            {
              gutenbergId: page === 1 ? 1 : 2,
              title: page === 1 ? 'First Page Book' : 'Second Page Book',
              authors: ['Example Author'],
              language: 'en',
              inLibrary: false,
              libraryBookId: null,
            },
          ],
          total: 25,
          page,
          pageSize: 20,
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);
    submitSearch('the');
    await screen.findByText('First Page Book');

    expect(screen.getByText('Page 1 of 2, 25 results')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Second Page Book')).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 2, 25 results')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('shows no-results message and keeps the query text', async () => {
    mockFetch((url) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url.startsWith('/api/gutenberg/search')) {
        return jsonResponse({ items: [], total: 0, page: 1, pageSize: 20 });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);
    submitSearch('zzzznotabook');

    expect(await screen.findByText('No books found')).toBeInTheDocument();
    expect(screen.getByLabelText('Search by title or author')).toHaveValue('zzzznotabook');
  });

  it('shows the catalog unavailable message when search returns 503', async () => {
    mockFetch((url) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url.startsWith('/api/gutenberg/search')) {
        return jsonResponse(
          { error: { code: 'CATALOG_UNAVAILABLE', message: 'The catalog is not available yet.' } },
          503,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);
    submitSearch('pride');

    expect(
      await screen.findByText('Catalog not available yet. Use Refresh catalog to load it.'),
    ).toBeInTheDocument();
  });

  it('shows an out-of-range empty state with a way back to page 1', async () => {
    let pageTwoServed = false;
    mockFetch((url) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url.startsWith('/api/gutenberg/search')) {
        const page = Number(new URL(url, 'http://localhost').searchParams.get('page'));
        if (page === 2 && !pageTwoServed) {
          pageTwoServed = true;
          return jsonResponse({ items: [], total: 5, page: 2, pageSize: 20 });
        }
        return jsonResponse({
          items: [
            {
              gutenbergId: 1342,
              title: 'Pride and Prejudice',
              authors: ['Austen, Jane, 1775-1817'],
              language: 'en',
              inLibrary: false,
              libraryBookId: null,
            },
          ],
          total: 25,
          page,
          pageSize: 20,
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);
    submitSearch('the');
    await screen.findByText('Pride and Prejudice');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByText('No books on this page.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to page 1' }));
    expect(await screen.findByText('Pride and Prejudice')).toBeInTheDocument();
  });

  it('recovers from an initial catalog load failure using Refresh catalog', async () => {
    let refreshed = false;
    mockFetch((url, init) => {
      if (url === '/api/gutenberg/catalog') {
        if (!refreshed) {
          return jsonResponse({
            loaded: false,
            loading: false,
            refreshing: false,
            updatedAt: null,
            bookCount: 0,
            lastError: 'mirror down',
          });
        }
        return jsonResponse(loadedCatalog);
      }
      if (url === '/api/gutenberg/catalog/refresh' && init?.method === 'POST') {
        refreshed = true;
        return jsonResponse({ updatedAt: loadedCatalog.updatedAt, bookCount: 45 });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    expect(await screen.findByText('Catalog not available yet.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load the catalog. Use Refresh catalog to try again.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Refresh catalog' }));
    expect(await screen.findByText(/Catalog last updated:/)).toBeInTheDocument();
    expect(screen.queryByText('Catalog not available yet.')).not.toBeInTheDocument();
  });

  it('keeps the previous last-updated time when refresh fails', async () => {
    let refreshedOnce = false;
    mockFetch((url, init) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url === '/api/gutenberg/catalog/refresh' && init?.method === 'POST') {
        refreshedOnce = true;
        return jsonResponse(
          {
            error: {
              code: 'CATALOG_REFRESH_FAILED',
              message: 'Could not refresh the catalog. The existing catalog is still available.',
            },
          },
          502,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    const statusBefore = await screen.findByText(/Catalog last updated:/);
    const textBefore = statusBefore.textContent;

    fireEvent.click(screen.getByRole('button', { name: 'Refresh catalog' }));

    expect(
      await screen.findByText(
        'Could not refresh the catalog. The existing catalog is still available.',
      ),
    ).toBeInTheDocument();
    expect(refreshedOnce).toBe(true);
    expect(screen.getByText(/Catalog last updated:/).textContent).toBe(textBefore);
    expect(screen.getByRole('button', { name: 'Refresh catalog' })).toBeEnabled();
  });

  it('shows the refresh-in-progress message on 409', async () => {
    mockFetch((url, init) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url === '/api/gutenberg/catalog/refresh' && init?.method === 'POST') {
        return jsonResponse(
          {
            error: {
              code: 'REFRESH_IN_PROGRESS',
              message: 'A catalog refresh is already in progress.',
            },
          },
          409,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh catalog' }));

    expect(
      await screen.findByText('A catalog refresh is already in progress.'),
    ).toBeInTheDocument();
  });

  it('imports a book, shows progress, and updates the row', async () => {
    let releaseImport!: () => void;
    const importGate = new Promise<void>((resolve) => {
      releaseImport = resolve;
    });

    mockFetch(async (url, init) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url.startsWith('/api/gutenberg/search')) {
        return jsonResponse({
          items: [
            {
              gutenbergId: 1342,
              title: 'Pride and Prejudice',
              authors: ['Austen, Jane, 1775-1817'],
              language: 'en',
              inLibrary: false,
              libraryBookId: null,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }
      if (url === '/api/library/books' && init?.method === 'POST') {
        await importGate;
        return jsonResponse(
          {
            id: 'book-1',
            gutenbergId: 1342,
            title: 'Pride and Prejudice',
            authors: ['Austen, Jane, 1775-1817'],
            language: 'en',
            format: 'epub',
            sourceMirror: 'https://gutenberg.pglaf.org',
            importedAt: '2026-12-31T10:05:00.000Z',
          },
          201,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);
    submitSearch('pride');
    await screen.findByText('Pride and Prejudice');

    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const importingButton = await screen.findByRole('button', { name: 'Importing…' });
    expect(importingButton).toBeDisabled();

    releaseImport();
    expect(
      await screen.findByText('Added to your library: Pride and Prejudice'),
    ).toBeInTheDocument();
    expect(screen.getByText('In your library')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
  });

  it('handles 409 already-in-library during import', async () => {
    mockFetch((url, init) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url.startsWith('/api/gutenberg/search')) {
        return jsonResponse({
          items: [
            {
              gutenbergId: 1342,
              title: 'Pride and Prejudice',
              authors: ['Austen, Jane, 1775-1817'],
              language: 'en',
              inLibrary: false,
              libraryBookId: null,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }
      if (url === '/api/library/books' && init?.method === 'POST') {
        return jsonResponse(
          {
            error: {
              code: 'ALREADY_IN_LIBRARY',
              message: 'This book is already in your library.',
              details: { bookId: 'book-1' },
            },
          },
          409,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);
    submitSearch('pride');
    await screen.findByText('Pride and Prejudice');
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText('This book is already in your library.')).toBeInTheDocument();
    expect(screen.getByText('In your library')).toBeInTheDocument();
  });

  it('shows an import error and allows retry after a failed download', async () => {
    mockFetch((url, init) => {
      if (url === '/api/gutenberg/catalog') return jsonResponse(loadedCatalog);
      if (url.startsWith('/api/gutenberg/search')) {
        return jsonResponse({
          items: [
            {
              gutenbergId: 1342,
              title: 'Pride and Prejudice',
              authors: ['Austen, Jane, 1775-1817'],
              language: 'en',
              inLibrary: false,
              libraryBookId: null,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }
      if (url === '/api/library/books' && init?.method === 'POST') {
        return jsonResponse(
          {
            error: {
              code: 'DOWNLOAD_FAILED',
              message: 'Could not download this book from any mirror. Please try again.',
            },
          },
          502,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<SearchClient />);
    await screen.findByText(/Catalog last updated:/);
    submitSearch('pride');
    await screen.findByText('Pride and Prejudice');
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not download this book. Try again.',
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled();
    });
  });
});
