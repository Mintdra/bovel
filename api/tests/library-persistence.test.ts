import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { type Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createFakeMirror } from './helpers/fakeMirror';
import { withTestSession } from './helpers/auth';
import { createTestPool, prepareTestDb, resetTestDb } from './helpers/db';

describe('library persistence and M2 readiness', () => {
  let dataDir: string;

  beforeAll(async () => {
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bovel-persistence-'));
  });

  afterAll(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  it('keeps full content and metadata after an app restart without network', async () => {
    const firstPool = createTestPool();
    await prepareTestDb(firstPool);
    await resetTestDb(firstPool);
    await firstPool.query(
      `INSERT INTO gutenberg_catalog (gutenberg_id, title, authors, language)
       VALUES (1342, 'Pride and Prejudice', 'Austen, Jane, 1775-1817', 'en')`,
    );

    const importingMirror = createFakeMirror();
    const firstApp = await withTestSession(
      await buildApp({
        pool: firstPool,
        mirror: importingMirror,
        dataDir,
      }),
      firstPool,
    );
    const imported = await firstApp.inject({
      method: 'POST',
      url: '/library/books',
      payload: { gutenbergId: 1342 },
    });
    expect(imported.statusCode).toBe(201);
    expect(importingMirror.calls.books).toHaveLength(1);

    await firstApp.close();
    await firstPool.end();

    const secondPool: Pool = createTestPool();
    await prepareTestDb(secondPool);
    const offlineMirror = createFakeMirror({ failCatalog: true, failEpub: true, failTxt: true });
    const secondApp = await withTestSession(
      await buildApp({
        pool: secondPool,
        mirror: offlineMirror,
        dataDir,
      }),
      secondPool,
    );

    const list = await secondApp.inject({ method: 'GET', url: '/library/books' });
    expect(list.statusCode).toBe(200);
    expect(list.json().total).toBe(1);
    expect(list.json().items[0]).toMatchObject({
      gutenbergId: 1342,
      title: 'Pride and Prejudice',
      authors: ['Austen, Jane, 1775-1817'],
      language: 'en',
      format: 'epub',
      sourceMirror: 'https://gutenberg.pglaf.org',
    });

    const row = await secondPool.query<{ file_path: string }>('SELECT file_path FROM books');
    const stored = await fs.readFile(path.join(dataDir, row.rows[0].file_path));
    const expected = await fs.readFile(path.join(__dirname, 'fixtures/book.epub'));
    expect(stored.equals(expected)).toBe(true);

    const duplicate = await secondApp.inject({
      method: 'POST',
      url: '/library/books',
      payload: { gutenbergId: 1342 },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(offlineMirror.calls.books).toHaveLength(0);

    await secondApp.close();
    await secondPool.end();
  });
});
