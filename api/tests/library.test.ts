import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createFakeMirror, type FakeMirrorOptions } from './helpers/fakeMirror';
import { withTestSession } from './helpers/auth';
import { createTestPool, prepareTestDb, resetTestDb } from './helpers/db';

describe('library import and listing', () => {
  let pool: Pool;
  let dataDir: string;

  beforeAll(async () => {
    pool = createTestPool();
    await prepareTestDb(pool);
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bovel-library-'));
  });

  beforeEach(async () => {
    await resetTestDb(pool);
    await fs.rm(path.join(dataDir, 'books'), { recursive: true, force: true });
    await fs.rm(path.join(dataDir, 'tmp'), { recursive: true, force: true });
    await pool.query(
      `INSERT INTO gutenberg_catalog (gutenberg_id, title, authors, language)
       VALUES
         (1342, 'Pride and Prejudice', 'Austen, Jane, 1775-1817', 'en'),
         (1343, 'Emma', 'Austen, Jane, 1775-1817', 'en')`,
    );
  });

  afterAll(async () => {
    await pool.end();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  async function makeApp(options: FakeMirrorOptions = {}) {
    const mirror = createFakeMirror(options);
    const app = await withTestSession(await buildApp({ pool, mirror, dataDir }), pool);
    return { app, mirror };
  }

  it('imports a book as EPUB and stores the file and metadata', async () => {
    const { app, mirror } = await makeApp();

    const response = await app.inject({
      method: 'POST',
      url: '/library/books',
      payload: { gutenbergId: 1342 },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      gutenbergId: 1342,
      title: 'Pride and Prejudice',
      authors: ['Austen, Jane, 1775-1817'],
      language: 'en',
      format: 'epub',
      sourceMirror: 'https://gutenberg.pglaf.org',
    });
    expect(response.json().importedAt).toEqual(expect.any(String));
    expect(mirror.calls.books).toEqual([{ gutenbergId: 1342, format: 'epub' }]);

    const row = await pool.query<{ file_path: string }>('SELECT file_path FROM books');
    const stored = await fs.readFile(path.join(dataDir, row.rows[0].file_path));
    const expected = await fs.readFile(path.join(__dirname, 'fixtures/book.epub'));
    expect(stored.equals(expected)).toBe(true);

    await app.close();
  });

  it('falls back to TXT when EPUB is unavailable', async () => {
    const { app, mirror } = await makeApp({ failEpub: true });

    const response = await app.inject({
      method: 'POST',
      url: '/library/books',
      payload: { gutenbergId: 1342 },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().format).toBe('txt');
    expect(mirror.calls.books).toEqual([
      { gutenbergId: 1342, format: 'epub' },
      { gutenbergId: 1342, format: 'txt' },
    ]);
    await app.close();
  });

  it('rejects invalid bodies and unknown catalog ids', async () => {
    const { app } = await makeApp();

    const invalid = await app.inject({ method: 'POST', url: '/library/books', payload: {} });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe('VALIDATION_ERROR');

    const missing = await app.inject({
      method: 'POST',
      url: '/library/books',
      payload: { gutenbergId: 999999 },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('BOOK_NOT_FOUND');
    await app.close();
  });

  it('does not create duplicates on repeated imports', async () => {
    const { app, mirror } = await makeApp();
    const payload = { gutenbergId: 1342 };

    const first = await app.inject({ method: 'POST', url: '/library/books', payload });
    const second = await app.inject({ method: 'POST', url: '/library/books', payload });

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('ALREADY_IN_LIBRARY');
    expect(second.json().error.details.bookId).toBe(first.json().id);
    expect(mirror.calls.books).toHaveLength(1);

    const count = await pool.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM books');
    expect(count.rows[0].count).toBe(1);
    await app.close();
  });

  it('allows exactly one row under concurrent duplicate imports', async () => {
    const { app } = await makeApp();
    const payload = { gutenbergId: 1342 };

    const responses = await Promise.all([
      app.inject({ method: 'POST', url: '/library/books', payload }),
      app.inject({ method: 'POST', url: '/library/books', payload }),
    ]);
    const statuses = responses.map((response) => response.statusCode).sort();
    expect(statuses).toEqual([201, 409]);

    const count = await pool.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM books');
    expect(count.rows[0].count).toBe(1);
    await app.close();
  });

  it('leaves no row or temp files when every download fails', async () => {
    const { app } = await makeApp({ failEpub: true, failTxt: true });

    const response = await app.inject({
      method: 'POST',
      url: '/library/books',
      payload: { gutenbergId: 1342 },
    });

    expect(response.statusCode).toBe(502);
    expect(response.json().error.code).toBe('DOWNLOAD_FAILED');

    const count = await pool.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM books');
    expect(count.rows[0].count).toBe(0);

    const tmpEntries = await fs.readdir(path.join(dataDir, 'tmp')).catch(() => []);
    expect(tmpEntries).toEqual([]);
    await app.close();
  });

  it('lists the library newest first with pagination', async () => {
    const { app } = await makeApp();

    const empty = await app.inject({ method: 'GET', url: '/library/books' });
    expect(empty.json()).toMatchObject({ items: [], total: 0, page: 1, pageSize: 20 });

    await app.inject({ method: 'POST', url: '/library/books', payload: { gutenbergId: 1342 } });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await app.inject({ method: 'POST', url: '/library/books', payload: { gutenbergId: 1343 } });

    const list = await app.inject({ method: 'GET', url: '/library/books?page=1&pageSize=20' });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBe(2);
    expect(list.json().items[0].gutenbergId).toBe(1343);
    expect(list.json().items[1].gutenbergId).toBe(1342);
    expect(list.json().items[0].format).toBe('epub');
    expect(list.json().items[0].importedAt).toEqual(expect.any(String));

    await app.close();
  });
});
