import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { AppError } from '../lib/errors';
import { type BookFormat, MirrorError, type MirrorClient } from '../mirror/types';
import { MAX_UPLOAD_BYTES, ParseError, parseBook, type ParsedChapter } from './parse';

export interface ReadingProgress {
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  scrollFraction: number;
  updatedAt: string;
}

export interface LibraryBook {
  id: string;
  gutenbergId: number | null;
  title: string;
  authors: string[];
  language: string;
  format: BookFormat | null;
  source: 'gutenberg' | 'upload' | 'authored';
  sourceMirror: string;
  importedAt: string;
  chapterCount: number;
  progress: ReadingProgress | null;
}

export interface LibraryPage {
  items: LibraryBook[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ChapterSummary {
  id: string;
  number: number;
  title: string;
}

export interface ChapterContent extends ChapterSummary {
  content: string;
  contentJson: unknown | null;
}

export interface BookOutline {
  book: LibraryBook;
  chapters: ChapterSummary[];
}

export interface LibraryService {
  importBook(userId: string, gutenbergId: number): Promise<LibraryBook>;
  uploadBook(userId: string, filename: string, buffer: Buffer): Promise<LibraryBook>;
  list(userId: string, page: number, pageSize: number): Promise<LibraryPage>;
  deleteBook(userId: string, bookId: string): Promise<void>;
  getBookOutline(userId: string, bookId: string): Promise<BookOutline>;
  getChapterContent(userId: string, bookId: string, chapterId: string): Promise<ChapterContent>;
  getProgress(userId: string, bookId: string): Promise<ReadingProgress | null>;
  saveProgress(
    userId: string,
    bookId: string,
    chapterId: string,
    scrollFraction: number,
  ): Promise<ReadingProgress>;
}

interface BookRow {
  id: string;
  gutenberg_id: number | null;
  title: string;
  authors: string;
  language: string;
  format: BookFormat | null;
  source: 'gutenberg' | 'upload' | 'authored';
  source_mirror: string;
  file_path: string | null;
  imported_at: Date;
  chapter_count?: number;
  progress_chapter_id?: string | null;
  progress_chapter_number?: number | null;
  progress_chapter_title?: string | null;
  progress_scroll_fraction?: string | number | null;
  progress_updated_at?: Date | null;
}

const BOOK_COLUMNS = `b.id, b.gutenberg_id, b.title, b.authors, b.language, b.format, b.source,
  b.source_mirror, b.file_path, b.imported_at,
  (SELECT COUNT(*)::int FROM chapters c WHERE c.book_id = b.id) AS chapter_count,
  p.chapter_id AS progress_chapter_id,
  pc.chapter_number AS progress_chapter_number,
  pc.title AS progress_chapter_title,
  p.scroll_fraction AS progress_scroll_fraction,
  p.updated_at AS progress_updated_at`;

function splitAuthors(raw: string): string[] {
  return raw
    .split(';')
    .map((author) => author.trim())
    .filter(Boolean);
}

function progressFromRow(row: BookRow): ReadingProgress | null {
  if (!row.progress_chapter_id || row.progress_chapter_number == null) {
    return null;
  }
  return {
    chapterId: row.progress_chapter_id,
    chapterNumber: row.progress_chapter_number,
    chapterTitle: row.progress_chapter_title ?? '',
    scrollFraction: Number(row.progress_scroll_fraction ?? 0),
    updatedAt: row.progress_updated_at
      ? new Date(row.progress_updated_at).toISOString()
      : new Date(0).toISOString(),
  };
}

function toBook(row: BookRow): LibraryBook {
  return {
    id: row.id,
    gutenbergId: row.gutenberg_id,
    title: row.title,
    authors: splitAuthors(row.authors),
    language: row.language,
    format: row.format,
    source: row.source,
    sourceMirror: row.source_mirror,
    importedAt: new Date(row.imported_at).toISOString(),
    chapterCount: row.chapter_count ?? 0,
    progress: progressFromRow(row),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string }).code === '23505';
}

export function createLibraryService({
  pool,
  mirror,
  dataDir,
}: {
  pool: Pool;
  mirror: MirrorClient;
  dataDir: string;
}): LibraryService {
  async function findCatalogEntry(gutenbergId: number) {
    const result = await pool.query<{
      gutenberg_id: number;
      title: string;
      authors: string;
      language: string;
    }>(
      `SELECT gutenberg_id, title, authors, language
       FROM gutenberg_catalog
       WHERE gutenberg_id = $1`,
      [gutenbergId],
    );
    return result.rows[0] ?? null;
  }

  async function findBookById(userId: string, bookId: string): Promise<BookRow | null> {
    const result = await pool.query<BookRow>(
      `SELECT ${BOOK_COLUMNS}
       FROM books b
       LEFT JOIN reading_progress p ON p.book_id = b.id AND p.user_id = b.user_id
       LEFT JOIN chapters pc ON pc.id = p.chapter_id
       WHERE b.id = $1 AND b.user_id = $2`,
      [bookId, userId],
    );
    return result.rows[0] ?? null;
  }

  async function findExistingBook(userId: string, gutenbergId: number): Promise<BookRow | null> {
    const result = await pool.query<BookRow>(
      `SELECT ${BOOK_COLUMNS}
       FROM books b
       LEFT JOIN reading_progress p ON p.book_id = b.id AND p.user_id = b.user_id
       LEFT JOIN chapters pc ON pc.id = p.chapter_id
       WHERE b.user_id = $1 AND b.gutenberg_id = $2`,
      [userId, gutenbergId],
    );
    return result.rows[0] ?? null;
  }

  async function downloadBook(
    gutenbergId: number,
  ): Promise<{ format: BookFormat; bytes: Buffer; mirrorUrl: string }> {
    let lastError: unknown;
    for (const format of ['epub', 'txt'] as const) {
      try {
        const file = await mirror.fetchBookFile(gutenbergId, format);
        return { format, bytes: file.bytes, mirrorUrl: file.mirrorUrl };
      } catch (error) {
        lastError = error;
        if (!(error instanceof MirrorError)) {
          throw error;
        }
      }
    }
    if (lastError instanceof MirrorError) {
      throw new AppError(
        'DOWNLOAD_FAILED',
        'Could not download this book from any mirror. Please try again.',
      );
    }
    throw new AppError(
      'DOWNLOAD_FAILED',
      'Could not download this book from any mirror. Please try again.',
    );
  }

  async function importBook(userId: string, gutenbergId: number): Promise<LibraryBook> {
    const catalogEntry = await findCatalogEntry(gutenbergId);
    if (!catalogEntry) {
      throw new AppError('BOOK_NOT_FOUND', `Book ${gutenbergId} was not found in the catalog.`);
    }

    const existing = await findExistingBook(userId, gutenbergId);
    if (existing) {
      throw new AppError('ALREADY_IN_LIBRARY', 'This book is already in your library.', {
        bookId: existing.id,
      });
    }

    const download = await downloadBook(gutenbergId);
    const bookId = randomUUID();
    const relativePath = path.posix.join('books', userId, bookId, `source.${download.format}`);
    const finalPath = path.join(dataDir, relativePath);
    const tmpDir = path.join(dataDir, 'tmp', bookId);
    const tmpPath = path.join(tmpDir, `source.${download.format}`);

    await fs.mkdir(tmpDir, { recursive: true });
    await fs.writeFile(tmpPath, download.bytes);

    let inserted: BookRow;
    try {
      const result = await pool.query<BookRow>(
        `INSERT INTO books
         (id, user_id, gutenberg_id, title, authors, language, format, source, source_mirror, file_path)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'gutenberg', $8, $9)
         RETURNING id, gutenberg_id, title, authors, language, format, source, source_mirror,
                   file_path, imported_at`,
        [
          bookId,
          userId,
          gutenbergId,
          catalogEntry.title,
          catalogEntry.authors,
          catalogEntry.language,
          download.format,
          download.mirrorUrl,
          relativePath,
        ],
      );
      inserted = result.rows[0];
    } catch (error) {
      await fs.rm(tmpDir, { recursive: true, force: true });
      if (isUniqueViolation(error)) {
        const raced = await findExistingBook(userId, gutenbergId);
        throw new AppError('ALREADY_IN_LIBRARY', 'This book is already in your library.', {
          bookId: raced?.id,
        });
      }
      throw error;
    }

    try {
      await fs.mkdir(path.dirname(finalPath), { recursive: true });
      await fs.rename(tmpPath, finalPath);
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch {
      await pool.query('DELETE FROM books WHERE id = $1', [bookId]);
      await fs.rm(tmpDir, { recursive: true, force: true });
      throw new AppError('INTERNAL_ERROR', 'The downloaded book could not be saved.');
    }

    return toBook({ ...inserted, chapter_count: 0 });
  }

  async function insertChapters(
    client: { query: Pool['query'] },
    bookId: string,
    chapters: ParsedChapter[],
  ): Promise<void> {
    for (let index = 0; index < chapters.length; index += 1) {
      const chapter = chapters[index];
      await client.query(
        `INSERT INTO chapters (book_id, chapter_number, title, content_text)
         VALUES ($1, $2, $3, $4)`,
        [bookId, index + 1, chapter.title, chapter.contentText],
      );
    }
  }

  async function uploadBook(
    userId: string,
    filename: string,
    buffer: Buffer,
  ): Promise<LibraryBook> {
    const extension = path.extname(filename).toLowerCase();
    const format: BookFormat | null =
      extension === '.txt' ? 'txt' : extension === '.epub' ? 'epub' : null;
    if (!format) {
      throw new AppError('VALIDATION_ERROR', 'Only TXT and EPUB files are supported.');
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new AppError('FILE_TOO_LARGE', 'File is larger than 25 MB.');
    }

    let chapters: ParsedChapter[];
    try {
      chapters = parseBook(format, buffer);
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (error instanceof ParseError) {
        throw new AppError('VALIDATION_ERROR', error.message);
      }
      throw error;
    }

    const bookId = randomUUID();
    const title = path.basename(filename, extension) || 'Untitled book';
    const relativePath = path.posix.join('books', userId, bookId, `source.${format}`);
    const finalPath = path.join(dataDir, relativePath);
    const tmpDir = path.join(dataDir, 'tmp', bookId);
    const tmpPath = path.join(tmpDir, `source.${format}`);

    await fs.mkdir(tmpDir, { recursive: true });
    await fs.writeFile(tmpPath, buffer);

    const client = await pool.connect();
    let inserted: BookRow;
    try {
      await client.query('BEGIN');
      const result = await client.query<BookRow>(
        `INSERT INTO books
         (id, user_id, gutenberg_id, title, authors, language, format, source, source_mirror,
          file_path, original_filename)
         VALUES ($1, $2, NULL, $3, '', '', $4, 'upload', 'upload', $5, $6)
         RETURNING id, gutenberg_id, title, authors, language, format, source, source_mirror,
                   file_path, imported_at`,
        [bookId, userId, title, format, relativePath, filename],
      );
      inserted = result.rows[0];
      await insertChapters(client, bookId, chapters);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      await fs.rm(tmpDir, { recursive: true, force: true });
      throw error;
    } finally {
      client.release();
    }

    try {
      await fs.mkdir(path.dirname(finalPath), { recursive: true });
      await fs.rename(tmpPath, finalPath);
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch {
      await pool.query('DELETE FROM books WHERE id = $1', [bookId]);
      await fs.rm(tmpDir, { recursive: true, force: true });
      throw new AppError('INTERNAL_ERROR', 'The uploaded book could not be saved.');
    }

    return toBook({ ...inserted, chapter_count: chapters.length });
  }

  async function ensureChapters(book: BookRow): Promise<void> {
    if (book.source === 'authored') {
      return;
    }
    const countResult = await pool.query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM chapters WHERE book_id = $1',
      [book.id],
    );
    if ((countResult.rows[0]?.count ?? 0) > 0) {
      return;
    }

    let buffer: Buffer;
    try {
      if (!book.file_path) {
        throw new Error('missing path');
      }
      buffer = await fs.readFile(path.join(dataDir, book.file_path));
    } catch {
      throw new AppError('BOOK_NOT_FOUND', 'The stored book file is missing.');
    }

    if (!book.format) {
      throw new AppError('VALIDATION_ERROR', 'Could not read this book file.');
    }
    let chapters: ParsedChapter[];
    try {
      chapters = parseBook(book.format, buffer);
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError('VALIDATION_ERROR', 'Could not read this book file.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (let index = 0; index < chapters.length; index += 1) {
        const chapter = chapters[index];
        await client.query(
          `INSERT INTO chapters (book_id, chapter_number, title, content_text)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (book_id, chapter_number) DO NOTHING`,
          [book.id, index + 1, chapter.title, chapter.contentText],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function list(userId: string, page: number, pageSize: number): Promise<LibraryPage> {
    const offset = (page - 1) * pageSize;
    const totalResult = await pool.query<{ total: number }>(
      'SELECT COUNT(*)::int AS total FROM books WHERE user_id = $1',
      [userId],
    );
    const result = await pool.query<BookRow>(
      `SELECT ${BOOK_COLUMNS}
       FROM books b
       LEFT JOIN reading_progress p ON p.book_id = b.id AND p.user_id = b.user_id
       LEFT JOIN chapters pc ON pc.id = p.chapter_id
       WHERE b.user_id = $1
       ORDER BY b.imported_at DESC, b.id ASC
       LIMIT $2 OFFSET $3`,
      [userId, pageSize, offset],
    );

    return {
      items: result.rows.map(toBook),
      total: totalResult.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  async function deleteBook(userId: string, bookId: string): Promise<void> {
    const existing = await pool.query<{ file_path: string | null }>(
      'SELECT file_path FROM books WHERE id = $1 AND user_id = $2',
      [bookId, userId],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new AppError('BOOK_NOT_FOUND', 'Book not found.');
    }
    await pool.query('DELETE FROM books WHERE id = $1 AND user_id = $2', [bookId, userId]);
    if (row.file_path) {
      const bookDir = path.dirname(row.file_path);
      await fs.rm(path.join(dataDir, bookDir), { recursive: true, force: true });
      const userDir = path.dirname(bookDir);
      if (userDir !== '.' && userDir !== 'books') {
        await fs.rmdir(path.join(dataDir, userDir)).catch(() => undefined);
      }
    }
  }

  async function getBookOutline(userId: string, bookId: string): Promise<BookOutline> {
    const book = await findBookById(userId, bookId);
    if (!book) {
      throw new AppError('BOOK_NOT_FOUND', 'Book not found.');
    }
    await ensureChapters(book);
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
    const chapters: ChapterSummary[] = chaptersResult.rows.map((row) => ({
      id: row.id,
      number: row.chapter_number,
      title: row.title,
    }));
    const freshBook = await findBookById(userId, bookId);
    return {
      book: toBook({ ...(freshBook ?? book), chapter_count: chapters.length }),
      chapters,
    };
  }

  async function getChapterContent(
    userId: string,
    bookId: string,
    chapterId: string,
  ): Promise<ChapterContent> {
    const result = await pool.query<{
      id: string;
      chapter_number: number;
      title: string;
      content_text: string | null;
      content_json: unknown | null;
    }>(
      `SELECT c.id, c.chapter_number, c.title, c.content_text, c.content_json
       FROM chapters c
       JOIN books b ON b.id = c.book_id
       WHERE c.id = $1 AND c.book_id = $2 AND b.user_id = $3`,
      [chapterId, bookId, userId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError('CHAPTER_NOT_FOUND', 'Chapter not found.');
    }
    return {
      id: row.id,
      number: row.chapter_number,
      title: row.title,
      content: row.content_text ?? '',
      contentJson: row.content_json ?? null,
    };
  }

  async function getProgress(userId: string, bookId: string): Promise<ReadingProgress | null> {
    const book = await pool.query('SELECT 1 FROM books WHERE id = $1 AND user_id = $2', [
      bookId,
      userId,
    ]);
    if (book.rows.length === 0) {
      throw new AppError('BOOK_NOT_FOUND', 'Book not found.');
    }
    const result = await pool.query<BookRow>(
      `SELECT p.chapter_id AS progress_chapter_id,
              c.chapter_number AS progress_chapter_number,
              c.title AS progress_chapter_title,
              p.scroll_fraction AS progress_scroll_fraction,
              p.updated_at AS progress_updated_at
       FROM reading_progress p
       JOIN chapters c ON c.id = p.chapter_id
       WHERE p.user_id = $1 AND p.book_id = $2`,
      [userId, bookId],
    );
    const row = result.rows[0];
    if (!row) {
      return null;
    }
    return {
      chapterId: row.progress_chapter_id ?? '',
      chapterNumber: row.progress_chapter_number ?? 0,
      chapterTitle: row.progress_chapter_title ?? '',
      scrollFraction: Number(row.progress_scroll_fraction ?? 0),
      updatedAt: row.progress_updated_at
        ? new Date(row.progress_updated_at).toISOString()
        : new Date(0).toISOString(),
    };
  }

  async function saveProgress(
    userId: string,
    bookId: string,
    chapterId: string,
    scrollFraction: number,
  ): Promise<ReadingProgress> {
    const book = await pool.query('SELECT 1 FROM books WHERE id = $1 AND user_id = $2', [
      bookId,
      userId,
    ]);
    if (book.rows.length === 0) {
      throw new AppError('BOOK_NOT_FOUND', 'Book not found.');
    }
    const chapter = await pool.query<{ chapter_number: number; title: string }>(
      'SELECT chapter_number, title FROM chapters WHERE id = $1 AND book_id = $2',
      [chapterId, bookId],
    );
    const chapterRow = chapter.rows[0];
    if (!chapterRow) {
      throw new AppError('CHAPTER_NOT_FOUND', 'Chapter not found.');
    }

    const result = await pool.query<{ updated_at: Date }>(
      `INSERT INTO reading_progress (user_id, book_id, chapter_id, scroll_fraction, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (user_id, book_id) DO UPDATE
       SET chapter_id = EXCLUDED.chapter_id,
           scroll_fraction = EXCLUDED.scroll_fraction,
           updated_at = now()
       RETURNING updated_at`,
      [userId, bookId, chapterId, scrollFraction],
    );

    return {
      chapterId,
      chapterNumber: chapterRow.chapter_number,
      chapterTitle: chapterRow.title,
      scrollFraction,
      updatedAt: new Date(result.rows[0].updated_at).toISOString(),
    };
  }

  return {
    importBook,
    uploadBook,
    list,
    deleteBook,
    getBookOutline,
    getChapterContent,
    getProgress,
    saveProgress,
  };
}
