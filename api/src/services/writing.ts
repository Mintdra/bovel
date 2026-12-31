import type { Pool } from 'pg';
import { AppError } from '../lib/errors';
import {
  EMPTY_TIPTAP_DOC,
  type TiptapDoc,
  tiptapToPlainText,
  validateTiptapDoc,
} from '../lib/tiptap';

export interface WritingBook {
  id: string;
  title: string;
  chapterCount: number;
  createdAt: string;
}

export interface WritingChapterSummary {
  id: string;
  number: number;
  title: string;
}

export interface WritingChapter extends WritingChapterSummary {
  contentJson: TiptapDoc;
}

export interface WritingBookOutline {
  book: WritingBook;
  chapters: WritingChapterSummary[];
}

export interface WritingService {
  listBooks(userId: string): Promise<{ items: WritingBook[] }>;
  createBook(userId: string, title: string): Promise<WritingBook>;
  renameBook(userId: string, bookId: string, title: string): Promise<WritingBook>;
  deleteBook(userId: string, bookId: string): Promise<void>;
  getBookOutline(userId: string, bookId: string): Promise<WritingBookOutline>;
  createChapter(userId: string, bookId: string, title?: string): Promise<WritingChapter>;
  getChapter(userId: string, bookId: string, chapterId: string): Promise<WritingChapter>;
  saveChapter(
    userId: string,
    bookId: string,
    chapterId: string,
    title: string,
    contentJson: TiptapDoc,
  ): Promise<WritingChapter>;
  deleteChapter(userId: string, bookId: string, chapterId: string): Promise<void>;
  reorderChapters(
    userId: string,
    bookId: string,
    chapterIds: string[],
  ): Promise<WritingChapterSummary[]>;
  exportBook(userId: string, bookId: string): Promise<{ filename: string; text: string }>;
}

interface WritingBookRow {
  id: string;
  title: string;
  chapter_count: number;
  imported_at: Date;
}

function toWritingBook(row: WritingBookRow): WritingBook {
  return {
    id: row.id,
    title: row.title,
    chapterCount: row.chapter_count,
    createdAt: new Date(row.imported_at).toISOString(),
  };
}

function toChapter(row: {
  id: string;
  chapter_number: number;
  title: string;
  content_json: unknown;
}): WritingChapter {
  const contentJson = row.content_json ? validateTiptapDoc(row.content_json) : EMPTY_TIPTAP_DOC;
  return {
    id: row.id,
    number: row.chapter_number,
    title: row.title,
    contentJson,
  };
}

export function createWritingService({ pool }: { pool: Pool }): WritingService {
  async function assertAuthoredBook(userId: string, bookId: string): Promise<void> {
    const result = await pool.query(
      "SELECT 1 FROM books WHERE id = $1 AND user_id = $2 AND source = 'authored'",
      [bookId, userId],
    );
    if (result.rows.length === 0) {
      throw new AppError('BOOK_NOT_FOUND', 'Book not found.');
    }
  }

  async function listBooks(userId: string): Promise<{ items: WritingBook[] }> {
    const result = await pool.query<WritingBookRow>(
      `SELECT b.id, b.title, b.imported_at,
              (SELECT COUNT(*)::int FROM chapters c WHERE c.book_id = b.id) AS chapter_count
       FROM books b
       WHERE b.user_id = $1 AND b.source = 'authored'
       ORDER BY b.imported_at DESC, b.id ASC`,
      [userId],
    );
    return { items: result.rows.map(toWritingBook) };
  }

  async function createBook(userId: string, title: string): Promise<WritingBook> {
    const result = await pool.query<WritingBookRow>(
      `INSERT INTO books
       (user_id, gutenberg_id, title, authors, language, format, source, source_mirror, file_path)
       VALUES ($1, NULL, $2, '', '', NULL, 'authored', 'authored', NULL)
       RETURNING id, title, imported_at, 0 AS chapter_count`,
      [userId, title.trim()],
    );
    return toWritingBook(result.rows[0]);
  }

  async function renameBook(userId: string, bookId: string, title: string): Promise<WritingBook> {
    const result = await pool.query<WritingBookRow>(
      `UPDATE books
       SET title = $1
       WHERE id = $2 AND user_id = $3 AND source = 'authored'
       RETURNING id, title, imported_at,
                 (SELECT COUNT(*)::int FROM chapters c WHERE c.book_id = books.id) AS chapter_count`,
      [title.trim(), bookId, userId],
    );
    if (!result.rows[0]) {
      throw new AppError('BOOK_NOT_FOUND', 'Book not found.');
    }
    return toWritingBook(result.rows[0]);
  }

  async function deleteBook(userId: string, bookId: string): Promise<void> {
    await assertAuthoredBook(userId, bookId);
    await pool.query("DELETE FROM books WHERE id = $1 AND user_id = $2 AND source = 'authored'", [
      bookId,
      userId,
    ]);
  }

  async function getBookOutline(userId: string, bookId: string): Promise<WritingBookOutline> {
    const bookResult = await pool.query<WritingBookRow>(
      `SELECT b.id, b.title, b.imported_at,
              (SELECT COUNT(*)::int FROM chapters c WHERE c.book_id = b.id) AS chapter_count
       FROM books b
       WHERE b.id = $1 AND b.user_id = $2 AND b.source = 'authored'`,
      [bookId, userId],
    );
    const book = bookResult.rows[0];
    if (!book) {
      throw new AppError('BOOK_NOT_FOUND', 'Book not found.');
    }
    const chaptersResult = await pool.query<{
      id: string;
      chapter_number: number;
      title: string;
    }>(
      `SELECT id, chapter_number, title
       FROM chapters
       WHERE book_id = $1
       ORDER BY chapter_number ASC`,
      [bookId],
    );
    return {
      book: toWritingBook(book),
      chapters: chaptersResult.rows.map((row) => ({
        id: row.id,
        number: row.chapter_number,
        title: row.title,
      })),
    };
  }

  async function createChapter(
    userId: string,
    bookId: string,
    title?: string,
  ): Promise<WritingChapter> {
    await assertAuthoredBook(userId, bookId);
    const nextResult = await pool.query<{ next: number }>(
      `SELECT COALESCE(MAX(chapter_number), 0)::int + 1 AS next
       FROM chapters WHERE book_id = $1`,
      [bookId],
    );
    const number = nextResult.rows[0]?.next ?? 1;
    const chapterTitle = title?.trim() || `Chapter ${number}`;
    const result = await pool.query<{
      id: string;
      chapter_number: number;
      title: string;
      content_json: unknown;
    }>(
      `INSERT INTO chapters (book_id, chapter_number, title, content_text, content_json)
       VALUES ($1, $2, $3, NULL, $4::jsonb)
       RETURNING id, chapter_number, title, content_json`,
      [bookId, number, chapterTitle, JSON.stringify(EMPTY_TIPTAP_DOC)],
    );
    return toChapter(result.rows[0]);
  }

  async function getChapter(
    userId: string,
    bookId: string,
    chapterId: string,
  ): Promise<WritingChapter> {
    const result = await pool.query<{
      id: string;
      chapter_number: number;
      title: string;
      content_json: unknown;
    }>(
      `SELECT c.id, c.chapter_number, c.title, c.content_json
       FROM chapters c
       JOIN books b ON b.id = c.book_id
       WHERE c.id = $1 AND c.book_id = $2 AND b.user_id = $3 AND b.source = 'authored'`,
      [chapterId, bookId, userId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError('CHAPTER_NOT_FOUND', 'Chapter not found.');
    }
    return toChapter(row);
  }

  async function saveChapter(
    userId: string,
    bookId: string,
    chapterId: string,
    title: string,
    contentJson: TiptapDoc,
  ): Promise<WritingChapter> {
    await assertAuthoredBook(userId, bookId);
    const result = await pool.query<{
      id: string;
      chapter_number: number;
      title: string;
      content_json: unknown;
    }>(
      `UPDATE chapters c
       SET title = $1, content_json = $2::jsonb
       FROM books b
       WHERE c.id = $3 AND c.book_id = $4 AND b.id = c.book_id AND b.user_id = $5
         AND b.source = 'authored'
       RETURNING c.id, c.chapter_number, c.title, c.content_json`,
      [title.trim(), JSON.stringify(contentJson), chapterId, bookId, userId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError('CHAPTER_NOT_FOUND', 'Chapter not found.');
    }
    return toChapter(row);
  }

  async function deleteChapter(userId: string, bookId: string, chapterId: string): Promise<void> {
    await assertAuthoredBook(userId, bookId);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const deleted = await client.query(
        'DELETE FROM chapters WHERE id = $1 AND book_id = $2 RETURNING id',
        [chapterId, bookId],
      );
      if (deleted.rows.length === 0) {
        throw new AppError('CHAPTER_NOT_FOUND', 'Chapter not found.');
      }
      const remaining = await client.query<{ id: string }>(
        'SELECT id FROM chapters WHERE book_id = $1 ORDER BY chapter_number ASC',
        [bookId],
      );
      if (remaining.rows.length > 0) {
        await client.query(
          'UPDATE chapters SET chapter_number = chapter_number + 10000 WHERE book_id = $1',
          [bookId],
        );
        for (let index = 0; index < remaining.rows.length; index += 1) {
          await client.query('UPDATE chapters SET chapter_number = $1 WHERE id = $2', [
            index + 1,
            remaining.rows[index].id,
          ]);
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function reorderChapters(
    userId: string,
    bookId: string,
    chapterIds: string[],
  ): Promise<WritingChapterSummary[]> {
    await assertAuthoredBook(userId, bookId);
    const current = await pool.query<{ id: string }>(
      'SELECT id FROM chapters WHERE book_id = $1 ORDER BY chapter_number ASC',
      [bookId],
    );
    const existingIds = current.rows.map((row) => row.id);
    const unique = new Set(chapterIds);
    if (
      chapterIds.length !== existingIds.length ||
      unique.size !== chapterIds.length ||
      !existingIds.every((id) => unique.has(id))
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        'chapterIds must contain every chapter of this book exactly once.',
      );
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'UPDATE chapters SET chapter_number = chapter_number + 10000 WHERE book_id = $1',
        [bookId],
      );
      for (let index = 0; index < chapterIds.length; index += 1) {
        await client.query(
          'UPDATE chapters SET chapter_number = $1 WHERE id = $2 AND book_id = $3',
          [index + 1, chapterIds[index], bookId],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    const result = await pool.query<{ id: string; chapter_number: number; title: string }>(
      `SELECT id, chapter_number, title FROM chapters
       WHERE book_id = $1 ORDER BY chapter_number ASC`,
      [bookId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      number: row.chapter_number,
      title: row.title,
    }));
  }

  async function exportBook(
    userId: string,
    bookId: string,
  ): Promise<{ filename: string; text: string }> {
    const bookResult = await pool.query<{ title: string }>(
      "SELECT title FROM books WHERE id = $1 AND user_id = $2 AND source = 'authored'",
      [bookId, userId],
    );
    const book = bookResult.rows[0];
    if (!book) {
      throw new AppError('BOOK_NOT_FOUND', 'Book not found.');
    }
    const chapters = await pool.query<{ title: string; content_json: unknown }>(
      `SELECT title, content_json FROM chapters
       WHERE book_id = $1 ORDER BY chapter_number ASC`,
      [bookId],
    );
    const parts = chapters.rows.map((chapter) => {
      const doc = validateTiptapDoc(chapter.content_json ?? EMPTY_TIPTAP_DOC);
      const body = tiptapToPlainText(doc);
      return body ? `${chapter.title}\n\n${body}` : chapter.title;
    });
    const filename = book.title.replace(/[^a-z0-9 _-]/gi, '').trim() || 'book';
    return { filename, text: parts.join('\n\n\n').trimEnd() + '\n' };
  }

  return {
    listBooks,
    createBook,
    renameBook,
    deleteBook,
    getBookOutline,
    createChapter,
    getChapter,
    saveChapter,
    deleteChapter,
    reorderChapters,
    exportBook,
  };
}
