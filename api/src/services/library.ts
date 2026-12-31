import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { AppError } from '../lib/errors';
import { DEFAULT_USER_ID } from '../lib/user';
import { type BookFormat, MirrorError, type MirrorClient } from '../mirror/types';

export interface LibraryBook {
  id: string;
  gutenbergId: number;
  title: string;
  authors: string[];
  language: string;
  format: BookFormat;
  sourceMirror: string;
  importedAt: string;
}

export interface LibraryPage {
  items: LibraryBook[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LibraryService {
  importBook(gutenbergId: number): Promise<LibraryBook>;
  list(page: number, pageSize: number): Promise<LibraryPage>;
}

interface BookRow {
  id: string;
  gutenberg_id: number;
  title: string;
  authors: string;
  language: string;
  format: BookFormat;
  source_mirror: string;
  imported_at: Date;
}

function splitAuthors(raw: string): string[] {
  return raw
    .split(';')
    .map((author) => author.trim())
    .filter(Boolean);
}

function toBook(row: BookRow): LibraryBook {
  return {
    id: row.id,
    gutenbergId: row.gutenberg_id,
    title: row.title,
    authors: splitAuthors(row.authors),
    language: row.language,
    format: row.format,
    sourceMirror: row.source_mirror,
    importedAt: new Date(row.imported_at).toISOString(),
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

  async function findExistingBook(gutenbergId: number): Promise<BookRow | null> {
    const result = await pool.query<BookRow>(
      `SELECT id, gutenberg_id, title, authors, language, format, source_mirror, imported_at
       FROM books
       WHERE user_id = $1 AND gutenberg_id = $2`,
      [DEFAULT_USER_ID, gutenbergId],
    );
    return result.rows[0] ?? null;
  }

  async function downloadBook(
    gutenbergId: number,
  ): Promise<{ format: BookFormat; bytes: Buffer; mirrorUrl: string }> {
    for (const format of ['epub', 'txt'] as const) {
      try {
        const file = await mirror.fetchBookFile(gutenbergId, format);
        return { format, bytes: file.bytes, mirrorUrl: file.mirrorUrl };
      } catch (error) {
        if (!(error instanceof MirrorError)) {
          throw error;
        }
      }
    }

    throw new AppError(
      'DOWNLOAD_FAILED',
      'Could not download this book from any mirror. Please try again.',
    );
  }

  async function importBook(gutenbergId: number): Promise<LibraryBook> {
    const catalogEntry = await findCatalogEntry(gutenbergId);
    if (!catalogEntry) {
      throw new AppError('BOOK_NOT_FOUND', `Book ${gutenbergId} was not found in the catalog.`);
    }

    const existing = await findExistingBook(gutenbergId);
    if (existing) {
      throw new AppError('ALREADY_IN_LIBRARY', 'This book is already in your library.', {
        bookId: existing.id,
      });
    }

    const download = await downloadBook(gutenbergId);
    const bookId = randomUUID();
    const relativePath = path.posix.join(
      'books',
      DEFAULT_USER_ID,
      bookId,
      `source.${download.format}`,
    );
    const finalPath = path.join(dataDir, relativePath);
    const tmpDir = path.join(dataDir, 'tmp', bookId);
    const tmpPath = path.join(tmpDir, `source.${download.format}`);

    await fs.mkdir(tmpDir, { recursive: true });
    await fs.writeFile(tmpPath, download.bytes);

    let inserted: BookRow;
    try {
      const result = await pool.query<BookRow>(
        `INSERT INTO books
         (id, user_id, gutenberg_id, title, authors, language, format, source_mirror, file_path)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, gutenberg_id, title, authors, language, format, source_mirror, imported_at`,
        [
          bookId,
          DEFAULT_USER_ID,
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
        const raced = await findExistingBook(gutenbergId);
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

    return toBook(inserted);
  }

  async function list(page: number, pageSize: number): Promise<LibraryPage> {
    const offset = (page - 1) * pageSize;
    const totalResult = await pool.query<{ total: number }>(
      'SELECT COUNT(*)::int AS total FROM books WHERE user_id = $1',
      [DEFAULT_USER_ID],
    );
    const result = await pool.query<BookRow>(
      `SELECT id, gutenberg_id, title, authors, language, format, source_mirror, imported_at
       FROM books
       WHERE user_id = $1
       ORDER BY imported_at DESC, id ASC
       LIMIT $2 OFFSET $3`,
      [DEFAULT_USER_ID, pageSize, offset],
    );

    return {
      items: result.rows.map(toBook),
      total: totalResult.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  return { importBook, list };
}
