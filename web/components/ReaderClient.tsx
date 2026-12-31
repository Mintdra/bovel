'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { renderTiptapToHtml } from '@/lib/render-tiptap';
import type {
  BookOutline,
  ChapterContent,
  ChapterSummary,
  LibraryBook,
  ReadingProgress,
} from '@/lib/types';

type FontSize = 'small' | 'medium' | 'large';
type Theme = 'light' | 'dark';

const FONT_CLASS: Record<FontSize, string> = {
  small: 'text-base leading-7',
  medium: 'text-lg leading-8',
  large: 'text-xl leading-9',
};

export function ReaderClient({ bookId }: { bookId: string }) {
  const [book, setBook] = useState<LibraryBook | null>(null);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [chapter, setChapter] = useState<ChapterContent | null>(null);
  const [currentChapterId, setCurrentChapterId] = useState<string | null>(null);
  const [loadingBook, setLoadingBook] = useState(true);
  const [loadingChapter, setLoadingChapter] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>('light');
  const [fontSize, setFontSize] = useState<FontSize>('medium');
  const restoreFractionRef = useRef<number | null>(null);
  const scrollSaveEnabledRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadChapter = useCallback(
    async (chapterId: string, restoreFraction: number | null) => {
      setLoadingChapter(true);
      setChapterError(null);
      setCurrentChapterId(chapterId);
      restoreFractionRef.current = restoreFraction;
      scrollSaveEnabledRef.current = false;
      try {
        const response = await apiFetch<ChapterContent>(
          `/library/books/${bookId}/chapters/${chapterId}`,
        );
        setChapter(response);
      } catch (caught) {
        setChapter(null);
        setChapterError((caught as Error).message || 'Could not load this chapter.');
      } finally {
        setLoadingChapter(false);
      }
    },
    [bookId],
  );

  const loadBook = useCallback(async () => {
    setLoadingBook(true);
    setError(null);
    try {
      const [outline, progress] = await Promise.all([
        apiFetch<BookOutline>(`/library/books/${bookId}/chapters`),
        apiFetch<ReadingProgress | null>(`/library/books/${bookId}/progress`),
      ]);
      setBook(outline.book);
      setChapters(outline.chapters);
      const initial = outline.chapters.find((item) => item.id === progress?.chapterId);
      const first = initial ?? outline.chapters[0];
      if (first) {
        await loadChapter(first.id, initial && progress ? progress.scrollFraction : null);
      } else {
        setError('This book has no readable chapters.');
      }
    } catch (caught) {
      setError((caught as Error).message || 'Could not load this book.');
    } finally {
      setLoadingBook(false);
    }
  }, [bookId, loadChapter]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (cancelled) {
        return;
      }
      await loadBook();
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [loadBook]);

  useEffect(() => {
    const storedTheme = window.localStorage.getItem('bovel-reader-theme');
    const storedFont = window.localStorage.getItem('bovel-reader-font');
    const frame = window.requestAnimationFrame(() => {
      if (storedTheme === 'dark' || storedTheme === 'light') {
        setTheme(storedTheme);
      }
      if (storedFont === 'small' || storedFont === 'medium' || storedFont === 'large') {
        setFontSize(storedFont);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function chooseTheme(next: Theme) {
    setTheme(next);
    window.localStorage.setItem('bovel-reader-theme', next);
  }

  function chooseFontSize(next: FontSize) {
    setFontSize(next);
    window.localStorage.setItem('bovel-reader-font', next);
  }

  // Restore the saved scroll position once chapter content has rendered.
  useEffect(() => {
    if (!chapter) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const fraction = restoreFractionRef.current;
      restoreFractionRef.current = null;
      if (fraction !== null) {
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        window.scrollTo(0, Math.max(0, fraction * Math.max(0, maxScroll)));
      } else {
        window.scrollTo(0, 0);
      }
      scrollSaveEnabledRef.current = true;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [chapter]);

  // Save reading position (debounced) as the user scrolls.
  useEffect(() => {
    if (!currentChapterId) {
      return;
    }
    const chapterId = currentChapterId;
    function handleScroll() {
      if (!scrollSaveEnabledRef.current) {
        return;
      }
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = setTimeout(() => {
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        const fraction = maxScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
        const rounded = Math.round(fraction * 10000) / 10000;
        void apiFetch<ReadingProgress>(`/library/books/${bookId}/progress`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chapterId, scrollFraction: rounded }),
        }).catch(() => undefined);
      }, 400);
    }
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, [bookId, currentChapterId]);

  async function selectChapter(chapterId: string) {
    if (chapterId === currentChapterId) {
      return;
    }
    await loadChapter(chapterId, null);
    void apiFetch<ReadingProgress>(`/library/books/${bookId}/progress`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chapterId, scrollFraction: 0 }),
    }).catch(() => undefined);
  }

  if (loadingBook) {
    return (
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
        <p className="text-sm text-ink-soft">Loading book…</p>
      </main>
    );
  }

  if (error || !book) {
    return (
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
        <div role="alert" className="border-l-2 border-alert pl-4">
          <p className="text-sm text-alert">{error ?? 'Book not found.'}</p>
          <button
            type="button"
            onClick={() => void loadBook()}
            className="mt-2 text-sm font-medium text-spine-dark underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
          >
            Try again
          </button>
        </div>
        <Link
          href="/library"
          className="mt-6 inline-block text-sm font-medium text-spine-dark underline underline-offset-4"
        >
          Back to library
        </Link>
      </main>
    );
  }

  const currentIndex = chapters.findIndex((item) => item.id === currentChapterId);
  const previousChapter = currentIndex > 0 ? chapters[currentIndex - 1] : null;
  const nextChapter = currentIndex >= 0 ? (chapters[currentIndex + 1] ?? null) : null;

  return (
    <div data-reader-theme={theme} className="flex flex-1 bg-paper text-ink">
      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-8 px-6 py-8 sm:px-10 lg:grid-cols-[16rem_minmax(0,1fr)] lg:px-14">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <Link
            href="/library"
            className="text-sm font-medium text-spine-dark underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
          >
            Back to library
          </Link>
          <h1 className="mt-4 font-serif text-3xl leading-tight">{book.title}</h1>
          <p className="mt-2 text-sm text-ink-soft">
            {book.authors.length > 0 ? book.authors.join('; ') : 'Unknown author'}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => chooseTheme(theme === 'dark' ? 'light' : 'dark')}
              className="border border-rule px-3 py-1.5 font-medium text-ink transition-colors hover:border-spine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
            >
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
            <label htmlFor="reader-font-size" className="sr-only">
              Font size
            </label>
            <select
              id="reader-font-size"
              value={fontSize}
              onChange={(event) => chooseFontSize(event.target.value as FontSize)}
              className="border border-rule bg-paper px-2 py-1.5 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
            >
              <option value="small">Small text</option>
              <option value="medium">Medium text</option>
              <option value="large">Large text</option>
            </select>
          </div>

          <nav aria-label="Chapters" className="mt-6 border-t border-rule pt-4">
            <p className="text-sm font-medium text-ink-soft">Chapters</p>
            <ol className="mt-2 max-h-80 space-y-1 overflow-y-auto pr-1">
              {chapters.map((item) => {
                const selected = item.id === currentChapterId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => void selectChapter(item.id)}
                      aria-current={selected ? 'true' : undefined}
                      className={`w-full px-2 py-1.5 text-left font-serif text-base leading-snug transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum ${
                        selected ? 'bg-spine text-paper' : 'text-ink hover:bg-rule/50'
                      }`}
                    >
                      {item.title}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        </aside>

        <section aria-label="Chapter text" className="min-w-0">
          {loadingChapter && <p className="text-sm text-ink-soft">Loading chapter…</p>}

          {chapterError && !loadingChapter && (
            <div role="alert" className="border-l-2 border-alert pl-4">
              <p className="text-sm text-alert">{chapterError}</p>
              {currentChapterId && (
                <button
                  type="button"
                  onClick={() => void loadChapter(currentChapterId, null)}
                  className="mt-2 text-sm font-medium text-spine-dark underline underline-offset-4"
                >
                  Try again
                </button>
              )}
            </div>
          )}

          {chapter && !loadingChapter && !chapterError && (
            <>
              <h2 className="border-b border-rule pb-4 font-serif text-3xl leading-tight text-spine-dark">
                {chapter.title}
              </h2>
              {chapter.contentJson ? (
                <div
                  className={`authored-content mt-6 max-w-[68ch] font-serif text-ink ${FONT_CLASS[fontSize]}`}
                  dangerouslySetInnerHTML={{ __html: renderTiptapToHtml(chapter.contentJson) }}
                />
              ) : (
                <article
                  className={`mt-6 max-w-[68ch] whitespace-pre-wrap font-serif text-ink ${FONT_CLASS[fontSize]}`}
                >
                  {chapter.content}
                </article>
              )}

              <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-5 text-sm">
                <button
                  type="button"
                  onClick={() => previousChapter && void selectChapter(previousChapter.id)}
                  disabled={!previousChapter}
                  className="border border-rule px-3 py-1.5 font-medium text-ink transition-colors hover:border-spine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous chapter
                </button>
                <span className="text-ink-soft">
                  Chapter {chapter.number} of {chapters.length}
                </span>
                <button
                  type="button"
                  onClick={() => nextChapter && void selectChapter(nextChapter.id)}
                  disabled={!nextChapter}
                  className="border border-rule px-3 py-1.5 font-medium text-ink transition-colors hover:border-spine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next chapter
                </button>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
