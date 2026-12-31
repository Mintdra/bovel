import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createCatalogService } from '../src/services/catalog';
import { createFakeMirror } from './helpers/fakeMirror';
import { withTestSession } from './helpers/auth';
import { createTestPool, prepareTestDb, resetTestDb } from './helpers/db';

const fixtureCsv = fs.readFileSync(path.join(__dirname, 'fixtures/catalog.csv'), 'utf8');

describe('catalog service and routes', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = createTestPool();
    await prepareTestDb(pool);
  });

  beforeEach(async () => {
    await resetTestDb(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function makeApp(options = {}) {
    const app = await buildApp({
      pool,
      mirror: createFakeMirror(options),
      dataDir: process.cwd(),
    });
    return withTestSession(app, pool);
  }

  it('imports only Text rows and reports catalog status', async () => {
    const app = await makeApp();
    const refresh = await app.inject({
      method: 'POST',
      url: '/gutenberg/catalog/refresh',
    });

    expect(refresh.statusCode).toBe(200);
    expect(refresh.json().bookCount).toBe(45);

    const status = await app.inject({ method: 'GET', url: '/gutenberg/catalog' });
    const body = status.json();
    expect(body).toMatchObject({
      loaded: true,
      loading: false,
      refreshing: false,
      bookCount: 45,
      lastError: null,
    });
    expect(body.updatedAt).toEqual(expect.any(String));

    const count = await pool.query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM gutenberg_catalog',
    );
    expect(count.rows[0].count).toBe(45);
    const nonText = await pool.query('SELECT 1 FROM gutenberg_catalog WHERE gutenberg_id = 9999');
    expect(nonText.rows).toHaveLength(0);

    await app.close();
  });

  it('searches by title and author with pagination and string[] authors', async () => {
    const app = await makeApp();
    await app.inject({ method: 'POST', url: '/gutenberg/catalog/refresh' });

    const pageOne = await app.inject({
      method: 'GET',
      url: '/gutenberg/search?q=the&page=1&pageSize=20',
    });
    expect(pageOne.statusCode).toBe(200);
    const first = pageOne.json();
    expect(first.total).toBe(25);
    expect(first.items).toHaveLength(20);
    expect(first.items[0].authors).toEqual(expect.any(Array));

    const pageTwo = await app.inject({
      method: 'GET',
      url: '/gutenberg/search?q=the&page=2&pageSize=20',
    });
    expect(pageTwo.json().items).toHaveLength(5);

    const authorSearch = await app.inject({ method: 'GET', url: '/gutenberg/search?q=austen' });
    expect(authorSearch.statusCode).toBe(200);
    expect(authorSearch.json().total).toBe(5);
    expect(authorSearch.json().items[0].title).toBe('Pride and Prejudice');
    expect(authorSearch.json().items[0].authors).toEqual(['Austen, Jane, 1775-1817']);
    expect(authorSearch.json().items[0].inLibrary).toBe(false);

    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO books
       (user_id, gutenberg_id, title, authors, language, format, source_mirror, file_path)
       VALUES ('00000000-0000-4000-8000-000000000001', 1342, 'Pride and Prejudice',
               'Austen, Jane, 1775-1817', 'en', 'epub', 'https://gutenberg.pglaf.org',
               'books/00000000-0000-4000-8000-000000000001/test/source.epub')
       RETURNING id`,
    );
    const withLibrary = await app.inject({ method: 'GET', url: '/gutenberg/search?q=pride' });
    expect(withLibrary.json().items[0].inLibrary).toBe(true);
    expect(withLibrary.json().items[0].libraryBookId).toBe(inserted.rows[0].id);

    await app.close();
  });

  it('validates search parameters', async () => {
    const app = await makeApp();
    await app.inject({ method: 'POST', url: '/gutenberg/catalog/refresh' });

    for (const url of [
      '/gutenberg/search?q=',
      '/gutenberg/search?q=the&page=0',
      '/gutenberg/search?q=the&pageSize=21',
    ]) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }

    await app.close();
  });

  it('returns 503 when no catalog snapshot exists', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/gutenberg/search?q=pride' });

    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe('CATALOG_UNAVAILABLE');
    await app.close();
  });

  it('handles out-of-range pages and special characters safely', async () => {
    const app = await makeApp();
    await app.inject({ method: 'POST', url: '/gutenberg/catalog/refresh' });

    const beyond = await app.inject({
      method: 'GET',
      url: '/gutenberg/search?q=the&page=99',
    });
    expect(beyond.statusCode).toBe(200);
    expect(beyond.json().items).toEqual([]);
    expect(beyond.json().total).toBe(25);

    for (const query of ['austen%27s', 'l%C3%A9tranger', 'o%27brien%21']) {
      const response = await app.inject({ method: 'GET', url: `/gutenberg/search?q=${query}` });
      expect(response.statusCode).toBe(200);
    }

    await app.close();
  });

  it('keeps the old catalog when a refresh fails', async () => {
    const firstApp = await makeApp();
    const firstRefresh = await firstApp.inject({
      method: 'POST',
      url: '/gutenberg/catalog/refresh',
    });
    const firstUpdatedAt = (
      await firstApp.inject({ method: 'GET', url: '/gutenberg/catalog' })
    ).json().updatedAt;
    expect(firstRefresh.statusCode).toBe(200);

    const failingApp = await makeApp({ failCatalog: true });
    const failed = await failingApp.inject({
      method: 'POST',
      url: '/gutenberg/catalog/refresh',
    });
    expect(failed.statusCode).toBe(502);
    expect(failed.json().error.code).toBe('CATALOG_REFRESH_FAILED');

    const status = await failingApp.inject({ method: 'GET', url: '/gutenberg/catalog' });
    expect(status.json().loaded).toBe(true);
    expect(status.json().updatedAt).toBe(firstUpdatedAt);

    const search = await failingApp.inject({ method: 'GET', url: '/gutenberg/search?q=pride' });
    expect(search.statusCode).toBe(200);
    expect(search.json().total).toBe(1);

    await firstApp.close();
    await failingApp.close();
  });

  it('blocks concurrent refreshes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const mirror = createFakeMirror();
    const slowMirror = {
      async fetchCatalogCsvGz() {
        await gate;
        return { bytes: gzipSync(fixtureCsv), mirrorUrl: 'https://gutenberg.pglaf.org' };
      },
      fetchBookFile: mirror.fetchBookFile,
    };
    const app = await buildApp({ pool, mirror: slowMirror, dataDir: process.cwd() });

    const first = app.inject({ method: 'POST', url: '/gutenberg/catalog/refresh' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await app.inject({ method: 'POST', url: '/gutenberg/catalog/refresh' });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('REFRESH_IN_PROGRESS');

    release();
    const firstResponse = await first;
    expect(firstResponse.statusCode).toBe(200);

    await app.close();
  });

  it('records an initial load failure and recovers on refresh', async () => {
    let fail = true;
    const mirror = {
      async fetchCatalogCsvGz() {
        if (fail) {
          throw new Error('mirror down');
        }
        return { bytes: gzipSync(fixtureCsv), mirrorUrl: 'https://gutenberg.pglaf.org' };
      },
      async fetchBookFile() {
        throw new Error('no book downloads in this test');
      },
    };
    const catalog = createCatalogService({ pool, mirror });

    await catalog.loadIfEmpty();
    const failedStatus = await catalog.getStatus();
    expect(failedStatus.loaded).toBe(false);
    expect(failedStatus.lastError).toContain('mirror down');
    await expect(catalog.search({ q: 'pride', page: 1, pageSize: 20 })).rejects.toMatchObject({
      code: 'CATALOG_UNAVAILABLE',
    });

    fail = false;
    const result = await catalog.refresh();
    expect(result.bookCount).toBe(45);
    const recovered = await catalog.getStatus();
    expect(recovered.loaded).toBe(true);
    expect(recovered.lastError).toBeNull();
  });

  it('searches a warm catalog first page in under 2 seconds', async () => {
    const app = await makeApp();
    await app.inject({ method: 'POST', url: '/gutenberg/catalog/refresh' });

    const startedAt = Date.now();
    const response = await app.inject({ method: 'GET', url: '/gutenberg/search?q=the' });
    const elapsed = Date.now() - startedAt;

    expect(response.statusCode).toBe(200);
    expect(elapsed).toBeLessThan(2000);
    await app.close();
  });
});
