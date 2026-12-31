import { gunzipSync } from 'node:zlib';
import { parse } from 'csv-parse/sync';
import type { Pool } from 'pg';
import { AppError } from '../lib/errors';
import { DEFAULT_USER_ID } from '../lib/user';
import type { MirrorClient } from '../mirror/types';

export interface CatalogRow {
  gutenbergId: number;
  title: string;
  authors: string;
  language: string;
  subjects: string;
  bookshelves: string;
  issued: string | null;
}

export interface CatalogStatus {
  loaded: boolean;
  loading: boolean;
  refreshing: boolean;
  updatedAt: string | null;
  bookCount: number;
  lastError: string | null;
}

export interface SearchParams {
  q: string;
  page: number;
  pageSize: number;
}

export interface SearchItem {
  gutenbergId: number;
  title: string;
  authors: string[];
  language: string;
  inLibrary: boolean;
  libraryBookId: string | null;
}

export interface SearchPage {
  items: SearchItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CatalogService {
  getStatus(): Promise<CatalogStatus>;
  refresh(): Promise<{ updatedAt: string; bookCount: number }>;
  loadIfEmpty(): Promise<void>;
  search(params: SearchParams): Promise<SearchPage>;
}

export function parseCatalogCsv(csv: string): CatalogRow[] {
  const records = parse(csv, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    bom: true,
    trim: true,
  }) as Array<Record<string, string>>;

  const rows: CatalogRow[] = [];
  for (const record of records) {
    if ((record.Type ?? '').trim() !== 'Text') {
      continue;
    }

    const idText = (record['Text#'] ?? '').trim();
    if (!/^\d+$/.test(idText)) {
      continue;
    }
    const gutenbergId = Number(idText);
    if (!Number.isInteger(gutenbergId) || gutenbergId <= 0) {
      continue;
    }

    const title = (record.Title ?? '').trim();
    if (!title) {
      continue;
    }

    rows.push({
      gutenbergId,
      title,
      authors: (record.Authors ?? '').trim(),
      language: (record.Language ?? '').trim(),
      subjects: (record.Subjects ?? '').trim(),
      bookshelves: (record.Bookshelves ?? '').trim(),
      issued: (record.Issued ?? '').trim() || null,
    });
  }

  return rows;
}

function splitAuthors(raw: string): string[] {
  return raw
    .split(';')
    .map((author) => author.trim())
    .filter(Boolean);
}

async function replaceCatalog(pool: Pool, rows: CatalogRow[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM gutenberg_catalog');

    const batchSize = 500;
    for (let start = 0; start < rows.length; start += batchSize) {
      const batch = rows.slice(start, start + batchSize);
      const values: string[] = [];
      const params: unknown[] = [];

      for (const row of batch) {
        const offset = params.length;
        values.push(
          `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7})`,
        );
        params.push(
          row.gutenbergId,
          row.title,
          row.authors,
          row.language,
          row.subjects,
          row.bookshelves,
          row.issued,
        );
      }

      await client.query(
        `INSERT INTO gutenberg_catalog
         (gutenberg_id, title, authors, language, subjects, bookshelves, issued)
         VALUES ${values.join(', ')}`,
        params,
      );
    }

    await client.query(
      `INSERT INTO catalog_meta (id, updated_at, book_count)
       VALUES (1, now(), $1)
       ON CONFLICT (id) DO UPDATE
       SET updated_at = EXCLUDED.updated_at, book_count = EXCLUDED.book_count`,
      [rows.length],
    );

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function createCatalogService({
  pool,
  mirror,
}: {
  pool: Pool;
  mirror: MirrorClient;
}): CatalogService {
  let loading = false;
  let refreshing = false;
  let lastError: string | null = null;

  async function getStatus(): Promise<CatalogStatus> {
    const result = await pool.query<{ updated_at: Date; book_count: number }>(
      'SELECT updated_at, book_count FROM catalog_meta WHERE id = 1',
    );
    const meta = result.rows[0];
    return {
      loaded: Boolean(meta),
      loading,
      refreshing,
      updatedAt: meta ? new Date(meta.updated_at).toISOString() : null,
      bookCount: meta?.book_count ?? 0,
      lastError,
    };
  }

  async function importFromMirror(): Promise<{ updatedAt: string; bookCount: number }> {
    const file = await mirror.fetchCatalogCsvGz();
    const csv = gunzipSync(file.bytes).toString('utf8');
    const rows = parseCatalogCsv(csv);
    if (rows.length === 0) {
      throw new Error('The downloaded catalog contained no readable book rows.');
    }

    await replaceCatalog(pool, rows);

    const result = await pool.query<{ updated_at: Date; book_count: number }>(
      'SELECT updated_at, book_count FROM catalog_meta WHERE id = 1',
    );
    const meta = result.rows[0];
    if (!meta) {
      throw new Error('Catalog metadata was not written.');
    }

    return {
      updatedAt: new Date(meta.updated_at).toISOString(),
      bookCount: meta.book_count,
    };
  }

  async function refresh(): Promise<{ updatedAt: string; bookCount: number }> {
    if (refreshing) {
      throw new AppError('REFRESH_IN_PROGRESS', 'A catalog refresh is already in progress.');
    }

    refreshing = true;
    lastError = null;
    try {
      return await importFromMirror();
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'Catalog refresh failed.';
      throw new AppError(
        'CATALOG_REFRESH_FAILED',
        'Could not refresh the catalog. The existing catalog is still available.',
      );
    } finally {
      refreshing = false;
    }
  }

  async function loadIfEmpty(): Promise<void> {
    if (loading || refreshing) {
      return;
    }

    const status = await getStatus();
    if (status.loaded) {
      return;
    }

    loading = true;
    lastError = null;
    try {
      await importFromMirror();
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'Initial catalog load failed.';
    } finally {
      loading = false;
    }
  }

  async function search(params: SearchParams): Promise<SearchPage> {
    const meta = await pool.query('SELECT 1 FROM catalog_meta WHERE id = 1');
    if (meta.rows.length === 0) {
      throw new AppError('CATALOG_UNAVAILABLE', 'The catalog is not available yet.');
    }

    const like = `%${params.q}%`;
    const prefix = `${params.q}%`;
    const offset = (params.page - 1) * params.pageSize;

    const totalResult = await pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM gutenberg_catalog
       WHERE title ILIKE $1 OR authors ILIKE $1`,
      [like],
    );

    const result = await pool.query<{
      gutenberg_id: number;
      title: string;
      authors: string;
      language: string;
      library_book_id: string | null;
    }>(
      `SELECT c.gutenberg_id, c.title, c.authors, c.language, b.id AS library_book_id
       FROM gutenberg_catalog c
       LEFT JOIN books b ON b.user_id = $2 AND b.gutenberg_id = c.gutenberg_id
       WHERE c.title ILIKE $1 OR c.authors ILIKE $1
       ORDER BY (c.title ILIKE $3) DESC, c.gutenberg_id ASC
       LIMIT $4 OFFSET $5`,
      [like, DEFAULT_USER_ID, prefix, params.pageSize, offset],
    );

    return {
      items: result.rows.map((row) => ({
        gutenbergId: row.gutenberg_id,
        title: row.title,
        authors: splitAuthors(row.authors),
        language: row.language,
        inLibrary: row.library_book_id !== null,
        libraryBookId: row.library_book_id,
      })),
      total: totalResult.rows[0]?.total ?? 0,
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  return { getStatus, refresh, loadIfEmpty, search };
}
