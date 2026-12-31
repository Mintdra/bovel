import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReaderClient } from '../components/ReaderClient';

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

const book = {
  id: 'book-1',
  gutenbergId: 1342,
  title: 'Pride and Prejudice',
  authors: ['Austen, Jane, 1775-1817'],
  language: 'en',
  format: 'epub',
  source: 'gutenberg',
  sourceMirror: 'https://gutenberg.pglaf.org',
  importedAt: '2026-12-31T10:05:00.000Z',
  chapterCount: 2,
  progress: null,
};

const chapters = [
  { id: 'c1', number: 1, title: 'Chapter 1' },
  { id: 'c2', number: 2, title: 'Chapter 2' },
];

beforeEach(() => {
  window.scrollTo = vi.fn();
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ReaderClient', () => {
  it('loads the book outline and first chapter, then navigates to the next chapter', async () => {
    const fetchMock = mockFetch((url, init) => {
      if (url === '/api/library/books/book-1/chapters') {
        return jsonResponse({ book, chapters });
      }
      if (url === '/api/library/books/book-1/progress' && init?.method !== 'PUT') {
        return jsonResponse(null);
      }
      if (url === '/api/library/books/book-1/chapters/c1') {
        return jsonResponse({ ...chapters[0], content: 'First chapter text.' });
      }
      if (url === '/api/library/books/book-1/chapters/c2') {
        return jsonResponse({ ...chapters[1], content: 'Second chapter text.' });
      }
      if (url === '/api/library/books/book-1/progress' && init?.method === 'PUT') {
        return jsonResponse({
          chapterId: 'c2',
          chapterNumber: 2,
          chapterTitle: 'Chapter 2',
          scrollFraction: 0,
          updatedAt: '2026-12-31T10:06:00.000Z',
        });
      }
      throw new Error(`Unexpected request: ${url} ${init?.method ?? ''}`);
    });

    render(<ReaderClient bookId="book-1" />);

    expect(await screen.findByText('First chapter text.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pride and Prejudice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous chapter' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next chapter' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Chapter 2' }));
    expect(await screen.findByText('Second chapter text.')).toBeInTheDocument();
    await waitFor(() => {
      const putCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          String(url) === '/api/library/books/book-1/progress' &&
          (init as RequestInit | undefined)?.method === 'PUT',
      );
      expect(putCall).toBeDefined();
      expect(JSON.parse(String((putCall?.[1] as RequestInit).body))).toEqual({
        chapterId: 'c2',
        scrollFraction: 0,
      });
    });
  });

  it('opens at the saved chapter and progress position', async () => {
    mockFetch((url) => {
      if (url === '/api/library/books/book-1/chapters') {
        return jsonResponse({ book, chapters });
      }
      if (url === '/api/library/books/book-1/progress') {
        return jsonResponse({
          chapterId: 'c2',
          chapterNumber: 2,
          chapterTitle: 'Chapter 2',
          scrollFraction: 0.5,
          updatedAt: '2026-12-31T10:06:00.000Z',
        });
      }
      if (url === '/api/library/books/book-1/chapters/c2') {
        return jsonResponse({ ...chapters[1], content: 'Saved chapter text.' });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<ReaderClient bookId="book-1" />);

    expect(await screen.findByText('Saved chapter text.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chapter 2' })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('toggles theme and font size and remembers them in localStorage', async () => {
    mockFetch((url) => {
      if (url === '/api/library/books/book-1/chapters') {
        return jsonResponse({ book, chapters });
      }
      if (url === '/api/library/books/book-1/progress') {
        return jsonResponse(null);
      }
      if (url === '/api/library/books/book-1/chapters/c1') {
        return jsonResponse({ ...chapters[0], content: 'First chapter text.' });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const { container } = render(<ReaderClient bookId="book-1" />);
    await screen.findByText('First chapter text.');

    const readerRoot = container.querySelector('[data-reader-theme]');
    expect(readerRoot).toHaveAttribute('data-reader-theme', 'light');

    fireEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    expect(readerRoot).toHaveAttribute('data-reader-theme', 'dark');
    expect(window.localStorage.getItem('bovel-reader-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Light mode' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Font size'), { target: { value: 'large' } });
    expect(window.localStorage.getItem('bovel-reader-font')).toBe('large');
    expect(screen.getByText('First chapter text.').className).toContain('text-xl');
  });

  it('shows an error with retry when the book fails to load', async () => {
    let attempts = 0;
    mockFetch((url) => {
      if (url === '/api/library/books/book-1/chapters') {
        attempts += 1;
        if (attempts === 1) {
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Book could not be loaded.' } },
            500,
          );
        }
        return jsonResponse({ book, chapters });
      }
      if (url === '/api/library/books/book-1/progress') return jsonResponse(null);
      if (url === '/api/library/books/book-1/chapters/c1') {
        return jsonResponse({ ...chapters[0], content: 'First chapter text.' });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<ReaderClient bookId="book-1" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Book could not be loaded.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('First chapter text.')).toBeInTheDocument();
  });
});
