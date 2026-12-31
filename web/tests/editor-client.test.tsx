import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorClient } from '../components/EditorClient';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

beforeAll(() => {
  if (!Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({
        top: 0,
        left: 0,
        bottom: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: [][Symbol.iterator],
      }) as unknown as DOMRectList;
  }
  if (!document.elementFromPoint) {
    document.elementFromPoint = () => null;
  }
});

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

const outline = {
  book: { id: 'book-1', title: 'My Novel', chapterCount: 1, createdAt: '2026-12-31T10:00:00.000Z' },
  chapters: [{ id: 'c1', number: 1, title: 'Chapter One' }],
};

const chapter = {
  id: 'c1',
  number: 1,
  title: 'Chapter One',
  contentJson: {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 1, textAlign: 'center' },
        content: [{ type: 'text', text: 'Opening Heading' }],
      },
      { type: 'paragraph', content: [{ type: 'text', text: 'Draft text' }] },
    ],
  },
};

beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('EditorClient', () => {
  it('loads the chapter, shows every toolbar control, previews, and autosaves title changes', async () => {
    const fetchMock = mockFetch((url, init) => {
      if (url === '/api/writing/books/book-1') return jsonResponse(outline);
      if (
        url === '/api/writing/books/book-1/chapters/c1' &&
        (!init?.method || init.method === 'GET')
      ) {
        return jsonResponse(chapter);
      }
      if (url === '/api/writing/books/book-1/chapters/c1' && init?.method === 'PUT') {
        return jsonResponse({ ...chapter, title: 'New Chapter Name' });
      }
      throw new Error(`Unexpected request: ${url} ${init?.method ?? ''}`);
    });

    render(<EditorClient bookId="book-1" />);

    await waitFor(() => expect(screen.getByLabelText('Chapter title')).toHaveValue('Chapter One'));

    expect(screen.getByRole('combobox', { name: 'Font family' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Font size' })).toBeInTheDocument();
    for (const label of [
      'Bold',
      'Italic',
      'Underline',
      'Heading 1',
      'Heading 2',
      'Heading 3',
      'Align left',
      'Align center',
      'Align right',
      'Align justify',
      'Bullet list',
      'Numbered list',
      'Undo',
      'Redo',
    ]) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByLabelText('Preview').innerHTML).toContain(
      '<h1 style="text-align: center">Opening Heading</h1>',
    );
    expect(screen.getByLabelText('Preview').innerHTML).toContain('<p>Draft text</p>');
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));

    const titleInput = screen.getByLabelText('Chapter title');
    fireEvent.change(titleInput, { target: { value: 'New Chapter Name' } });

    await waitFor(
      () => {
        const putCall = fetchMock.mock.calls.find(
          ([url, init]) =>
            String(url) === '/api/writing/books/book-1/chapters/c1' &&
            (init as RequestInit | undefined)?.method === 'PUT',
        );
        expect(putCall).toBeDefined();
        const offline = JSON.parse(String((putCall?.[1] as RequestInit).body)) as {
          title: string;
          contentJson: { type: string };
        };
        expect(offline.title).toBe('New Chapter Name');
        expect(offline.contentJson.type).toBe('doc');
      },
      { timeout: 3000 },
    );
  });
});
