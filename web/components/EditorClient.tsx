'use client';

import type { JSONContent } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '@/lib/api';
import {
  createEditorExtensions,
  EMPTY_DOC,
  FONT_FAMILIES,
  FONT_SIZES,
  TEXT_ALIGNMENTS,
} from '@/lib/editor-extensions';
import { renderTiptapToHtml } from '@/lib/render-tiptap';
import type {
  WritingBook,
  WritingBookOutline,
  WritingChapter,
  WritingChapterSummary,
} from '@/lib/types';

type SaveState = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';

const TOOL_BUTTON =
  'border border-rule px-2.5 py-1.5 text-sm font-medium text-ink transition-colors hover:border-spine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-not-allowed disabled:opacity-40';
const TOOL_BUTTON_ACTIVE = 'border-spine bg-spine text-paper hover:bg-spine-dark';

export function EditorClient({ bookId }: { bookId: string }) {
  const router = useRouter();
  const extensions = useMemo(() => createEditorExtensions(), []);
  const [book, setBook] = useState<WritingBook | null>(null);
  const [bookTitle, setBookTitle] = useState('');
  const [chapters, setChapters] = useState<WritingChapterSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [chapterTitle, setChapterTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [revision, setRevision] = useState(0);
  const suppressUpdateRef = useRef(false);
  const chapterIdRef = useRef<string | null>(null);
  const titleRef = useRef('');

  const editor = useEditor({
    extensions,
    content: EMPTY_DOC,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class:
          'authored-content min-h-[360px] max-w-[68ch] font-serif text-lg leading-8 text-ink focus:outline-none',
      },
    },
    onUpdate: () => {
      if (suppressUpdateRef.current) {
        return;
      }
      setSaveState('unsaved');
      setRevision((value) => value + 1);
    },
  });

  const loadChapterIntoEditor = useCallback(
    async (chapterId: string): Promise<WritingChapter> => {
      const chapter = await apiFetch<WritingChapter>(
        `/writing/books/${bookId}/chapters/${chapterId}`,
      );
      setCurrentId(chapter.id);
      chapterIdRef.current = chapter.id;
      setChapterTitle(chapter.title);
      titleRef.current = chapter.title;
      suppressUpdateRef.current = true;
      editor?.commands.setContent(chapter.contentJson as JSONContent, { emitUpdate: false });
      suppressUpdateRef.current = false;
      setRevision(0);
      setSaveState('saved');
      setSaveError(null);
      return chapter;
    },
    [bookId, editor],
  );

  useEffect(() => {
    if (!editor) {
      return;
    }
    let active = true;
    async function init() {
      try {
        const outline = await apiFetch<WritingBookOutline>(`/writing/books/${bookId}`);
        if (!active) {
          return;
        }
        setBook(outline.book);
        setBookTitle(outline.book.title);
        setChapters(outline.chapters);
        if (outline.chapters[0]) {
          await loadChapterIntoEditor(outline.chapters[0].id);
        } else {
          setCurrentId(null);
          chapterIdRef.current = null;
        }
      } catch (caught) {
        if (active) {
          setPageError((caught as Error).message || 'Could not load this book.');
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
  }, [bookId, editor, loadChapterIntoEditor]);

  const saveNow = useCallback(async () => {
    const chapterId = chapterIdRef.current;
    if (!chapterId || !editor) {
      return;
    }
    setSaveState('saving');
    setSaveError(null);
    try {
      const updated = await apiFetch<WritingChapter>(
        `/writing/books/${bookId}/chapters/${chapterId}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: titleRef.current.trim() || 'Untitled chapter',
            contentJson: editor.getJSON(),
          }),
        },
      );
      setSaveState('saved');
      setChapters((current) =>
        current.map((chapter) =>
          chapter.id === chapterId ? { ...chapter, title: updated.title } : chapter,
        ),
      );
    } catch (caught) {
      setSaveState('error');
      setSaveError((caught as Error).message || 'Could not save this chapter.');
    }
  }, [bookId, editor]);

  useEffect(() => {
    if (revision === 0 || !currentId) {
      return;
    }
    const timer = setTimeout(() => {
      void saveNow();
    }, 700);
    return () => clearTimeout(timer);
  }, [currentId, revision, saveNow]);

  async function handleSelectChapter(chapterId: string) {
    if (chapterId === currentId) {
      return;
    }
    setPageError(null);
    setNotice(null);
    if (revision > 0) {
      await saveNow();
    }
    try {
      await loadChapterIntoEditor(chapterId);
    } catch (caught) {
      setPageError((caught as Error).message || 'Could not load that chapter.');
    }
  }

  async function handleAddChapter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPageError(null);
    setNotice(null);
    if (revision > 0) {
      await saveNow();
    }
    try {
      const body = newChapterTitle.trim() ? { title: newChapterTitle.trim() } : {};
      const chapter = await apiFetch<WritingChapter>(`/writing/books/${bookId}/chapters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      setNewChapterTitle('');
      setChapters((current) => [
        ...current,
        { id: chapter.id, number: chapter.number, title: chapter.title },
      ]);
      await loadChapterIntoEditor(chapter.id);
      setNotice(`Added ${chapter.title}.`);
    } catch (caught) {
      setPageError((caught as Error).message || 'Could not add a chapter.');
    }
  }

  async function handleDeleteChapter(chapterId: string, title: string) {
    if (!window.confirm(`Delete "${title}"?`)) {
      return;
    }
    setPageError(null);
    try {
      await apiFetch<void>(`/writing/books/${bookId}/chapters/${chapterId}`, { method: 'DELETE' });
      const remaining = chapters.filter((chapter) => chapter.id !== chapterId);
      setChapters(remaining.map((chapter, index) => ({ ...chapter, number: index + 1 })));
      if (currentId === chapterId) {
        if (remaining[0]) {
          await loadChapterIntoEditor(remaining[0].id);
        } else {
          setCurrentId(null);
          chapterIdRef.current = null;
          setChapterTitle('');
          titleRef.current = '';
          editor?.commands.setContent(EMPTY_DOC, { emitUpdate: false });
          setSaveState('idle');
        }
      }
      setNotice(`Deleted ${title}.`);
    } catch (caught) {
      setPageError((caught as Error).message || 'Could not delete that chapter.');
    }
  }

  async function handleMoveChapter(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= chapters.length) {
      return;
    }
    const reordered = [...chapters];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    try {
      const result = await apiFetch<{ chapters: WritingChapterSummary[] }>(
        `/writing/books/${bookId}/chapters/order`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chapterIds: reordered.map((chapter) => chapter.id) }),
        },
      );
      setChapters(result.chapters);
    } catch (caught) {
      setPageError((caught as Error).message || 'Could not reorder chapters.');
    }
  }

  async function handleRenameBook() {
    const nextTitle = bookTitle.trim();
    if (!nextTitle || !book) {
      return;
    }
    try {
      const updated = await apiFetch<WritingBook>(`/writing/books/${bookId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: nextTitle }),
      });
      setBook(updated);
      setBookTitle(updated.title);
      setNotice('Book title saved.');
    } catch (caught) {
      setPageError((caught as Error).message || 'Could not rename this book.');
    }
  }

  async function handleDeleteBook() {
    if (!book || !window.confirm(`Delete "${book.title}" and all its chapters?`)) {
      return;
    }
    try {
      await apiFetch<void>(`/writing/books/${bookId}`, { method: 'DELETE' });
      router.push('/write');
      router.refresh();
    } catch (caught) {
      setPageError((caught as Error).message || 'Could not delete this book.');
    }
  }

  function handleExport() {
    if (revision > 0) {
      void saveNow();
    }
    const link = document.createElement('a');
    link.href = `/api/writing/books/${bookId}/export`;
    link.download = '';
    link.click();
  }

  const previewHtml = renderTiptapToHtml(editor ? editor.getJSON() : EMPTY_DOC);

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
        <p className="text-sm text-ink-soft">Loading editor…</p>
      </main>
    );
  }

  if (pageError && !book) {
    return (
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
        <div role="alert" className="border-l-2 border-alert pl-4">
          <p className="text-sm text-alert">{pageError}</p>
        </div>
        <Link
          href="/write"
          className="mt-6 inline-block text-sm font-medium text-spine-dark underline underline-offset-4"
        >
          Back to writing
        </Link>
      </main>
    );
  }

  const alignmentOf = (positions: Array<'paragraph' | 'heading'>) => {
    if (!editor) return null as string | null;
    for (const position of positions) {
      const value = editor.getAttributes(position).textAlign;
      if (typeof value === 'string') return value;
    }
    return null;
  };
  const currentAlign = alignmentOf(['heading', 'paragraph']);
  const textStyleAttrs = editor ? editor.getAttributes('textStyle') : {};
  const currentFontFamily =
    typeof textStyleAttrs.fontFamily === 'string' ? textStyleAttrs.fontFamily : '';
  const currentFontSize =
    typeof textStyleAttrs.fontSize === 'string' ? textStyleAttrs.fontSize : '';

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-6 sm:px-10 lg:px-14">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/write"
            className="text-sm font-medium text-spine-dark underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
          >
            Back to writing
          </Link>
          <label htmlFor="book-title" className="sr-only">
            Book title
          </label>
          <input
            id="book-title"
            value={bookTitle}
            onChange={(event) => setBookTitle(event.target.value)}
            onBlur={() => void handleRenameBook()}
            className="border-b border-rule bg-transparent px-1 font-serif text-2xl text-spine-dark focus:border-spine focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button
            type="button"
            onClick={() => setPreview((value) => !value)}
            className={TOOL_BUTTON}
          >
            {preview ? 'Keep editing' : 'Preview'}
          </button>
          <button type="button" onClick={handleExport} className={TOOL_BUTTON}>
            Export TXT
          </button>
          <button
            type="button"
            onClick={() => void handleDeleteBook()}
            className="border border-rule px-3 py-1.5 text-sm font-medium text-ink-soft transition-colors hover:border-alert hover:text-alert focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
          >
            Delete book
          </button>
        </div>
      </div>

      {(pageError || notice || saveError) && (
        <div className="mt-4 space-y-2">
          {pageError && (
            <p role="alert" className="border-l-2 border-alert pl-3 text-sm text-alert">
              {pageError}
            </p>
          )}
          {saveError && (
            <p role="alert" className="border-l-2 border-alert pl-3 text-sm text-alert">
              {saveError}
            </p>
          )}
          {notice && (
            <p role="status" className="border-l-2 border-spine pl-3 text-sm text-spine-dark">
              {notice}
            </p>
          )}
        </div>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside>
          <h1 className="font-serif text-xl text-ink">Chapters</h1>
          <form onSubmit={handleAddChapter} className="mt-3 flex flex-col gap-2">
            <label htmlFor="new-chapter-title" className="text-xs text-ink-soft">
              Add a chapter
            </label>
            <input
              id="new-chapter-title"
              value={newChapterTitle}
              onChange={(event) => setNewChapterTitle(event.target.value)}
              placeholder="Chapter title (optional)"
              className="border border-rule bg-white/60 px-2 py-1.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
            />
            <button type="submit" className={TOOL_BUTTON}>
              Add chapter
            </button>
          </form>

          <ol className="mt-4 space-y-1 border-t border-rule pt-3">
            {chapters.map((chapter, index) => {
              const selected = chapter.id === currentId;
              return (
                <li key={chapter.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleSelectChapter(chapter.id)}
                    aria-current={selected ? 'true' : undefined}
                    className={`min-w-0 flex-1 px-2 py-1.5 text-left font-serif text-base leading-snug focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum ${
                      selected ? 'bg-spine text-paper' : 'text-ink hover:bg-rule/50'
                    }`}
                  >
                    {chapter.title}
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${chapter.title} up`}
                    onClick={() => void handleMoveChapter(index, -1)}
                    disabled={index === 0}
                    className="border border-rule px-1.5 py-1 text-xs text-ink-soft disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${chapter.title} down`}
                    onClick={() => void handleMoveChapter(index, 1)}
                    disabled={index === chapters.length - 1}
                    className="border border-rule px-1.5 py-1 text-xs text-ink-soft disabled:opacity-30"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${chapter.title}`}
                    onClick={() => void handleDeleteChapter(chapter.id, chapter.title)}
                    className="border border-rule px-1.5 py-1 text-xs text-ink-soft hover:border-alert hover:text-alert"
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>

        <section aria-label="Chapter editor" className="min-w-0">
          {!currentId ? (
            <div className="border-y border-rule py-10">
              <p className="font-serif text-2xl text-ink">No chapters yet.</p>
              <p className="mt-2 text-sm text-ink-soft">Add a chapter to start writing.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="chapter-title" className="sr-only">
                  Chapter title
                </label>
                <input
                  id="chapter-title"
                  value={chapterTitle}
                  onChange={(event) => {
                    setChapterTitle(event.target.value);
                    titleRef.current = event.target.value;
                    setSaveState('unsaved');
                    setRevision((value) => value + 1);
                  }}
                  className="min-w-0 flex-1 border-b border-rule bg-transparent px-1 font-serif text-3xl text-spine-dark focus:border-spine focus:outline-none"
                />
                <p role="status" className="text-xs text-ink-soft">
                  {saveState === 'saving'
                    ? 'Saving…'
                    : saveState === 'unsaved'
                      ? 'Unsaved changes'
                      : saveState === 'saved'
                        ? 'Saved'
                        : saveState === 'error'
                          ? 'Save failed'
                          : ''}
                </p>
              </div>

              {!preview && (
                <div
                  role="toolbar"
                  aria-label="Formatting"
                  className="mt-4 flex flex-wrap items-center gap-2 border-y border-rule py-3"
                >
                  <select
                    aria-label="Font family"
                    value={currentFontFamily}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (!editor) return;
                      if (!value) {
                        editor.chain().focus().unsetFontFamily().run();
                      } else {
                        editor.chain().focus().setFontFamily(value).run();
                      }
                    }}
                    className="border border-rule bg-white/60 px-2 py-1.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
                  >
                    <option value="">Default font</option>
                    {FONT_FAMILIES.map((family) => (
                      <option key={family} value={family}>
                        {family}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Font size"
                    value={currentFontSize}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (!editor) return;
                      if (!value) {
                        editor.chain().focus().unsetFontSize().run();
                      } else {
                        editor.chain().focus().setFontSize(value).run();
                      }
                    }}
                    className="border border-rule bg-white/60 px-2 py-1.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
                  >
                    <option value="">Default size</option>
                    {FONT_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>

                  {(
                    [
                      ['Bold', 'bold', () => editor?.chain().focus().toggleBold().run()],
                      ['Italic', 'italic', () => editor?.chain().focus().toggleItalic().run()],
                      [
                        'Underline',
                        'underline',
                        () => editor?.chain().focus().toggleUnderline().run(),
                      ],
                    ] as const
                  ).map(([label, mark, action]) => (
                    <button
                      key={mark}
                      type="button"
                      aria-label={label}
                      aria-pressed={editor?.isActive(mark) ?? false}
                      onClick={action}
                      className={`${TOOL_BUTTON} ${editor?.isActive(mark) ? TOOL_BUTTON_ACTIVE : ''}`}
                    >
                      {label === 'Bold' ? 'B' : label === 'Italic' ? 'I' : 'U'}
                    </button>
                  ))}

                  {([1, 2, 3] as const).map((level) => (
                    <button
                      key={level}
                      type="button"
                      aria-label={`Heading ${level}`}
                      aria-pressed={editor?.isActive('heading', { level }) ?? false}
                      onClick={() => editor?.chain().focus().toggleHeading({ level }).run()}
                      className={`${TOOL_BUTTON} ${editor?.isActive('heading', { level }) ? TOOL_BUTTON_ACTIVE : ''}`}
                    >
                      H{level}
                    </button>
                  ))}

                  {TEXT_ALIGNMENTS.map((alignment) => {
                    const label = alignment.charAt(0).toUpperCase() + alignment.slice(1);
                    return (
                      <button
                        key={alignment}
                        type="button"
                        aria-label={`Align ${alignment}`}
                        aria-pressed={currentAlign === alignment}
                        onClick={() => editor?.chain().focus().setTextAlign(alignment).run()}
                        className={`${TOOL_BUTTON} ${currentAlign === alignment ? TOOL_BUTTON_ACTIVE : ''}`}
                      >
                        {label}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    aria-label="Bullet list"
                    aria-pressed={editor?.isActive('bulletList') ?? false}
                    onClick={() => editor?.chain().focus().toggleBulletList().run()}
                    className={`${TOOL_BUTTON} ${editor?.isActive('bulletList') ? TOOL_BUTTON_ACTIVE : ''}`}
                  >
                    Bullets
                  </button>
                  <button
                    type="button"
                    aria-label="Numbered list"
                    aria-pressed={editor?.isActive('orderedList') ?? false}
                    onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                    className={`${TOOL_BUTTON} ${editor?.isActive('orderedList') ? TOOL_BUTTON_ACTIVE : ''}`}
                  >
                    Numbers
                  </button>
                  <button
                    type="button"
                    aria-label="Undo"
                    onClick={() => editor?.chain().focus().undo().run()}
                    disabled={!editor || !editor.can().undo()}
                    className={TOOL_BUTTON}
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    aria-label="Redo"
                    onClick={() => editor?.chain().focus().redo().run()}
                    disabled={!editor || !editor.can().redo()}
                    className={TOOL_BUTTON}
                  >
                    Redo
                  </button>
                </div>
              )}

              <div className="mt-6 border-y border-rule py-5">
                {preview ? (
                  <div
                    aria-label="Preview"
                    className="authored-content max-w-[68ch] font-serif text-lg leading-8 text-ink"
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                ) : (
                  <EditorContent editor={editor} />
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
