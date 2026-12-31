import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createFakeMirror } from './helpers/fakeMirror';
import { withTestSession } from './helpers/auth';
import { createTestPool, prepareTestDb, resetTestDb } from './helpers/db';

const fixtures = path.join(__dirname, 'fixtures');
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

function multipart(filename: string, content: Buffer, contentType = 'application/octet-stream') {
  const boundary = '----bovelTestBoundary';
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return {
    payload,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

describe('uploads, reader, progress, and delete', () => {
  let pool: Pool;
  let dataDir: string;

  beforeAll(async () => {
    pool = createTestPool();
    await prepareTestDb(pool);
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bovel-reader-'));
  });

  beforeEach(async () => {
    await resetTestDb(pool);
    await fs.rm(path.join(dataDir, 'books'), { recursive: true, force: true });
    await fs.rm(path.join(dataDir, 'tmp'), { recursive: true, force: true });
  });

  afterAll(async () => {
    await pool.end();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  async function makeApp() {
    const app = await buildApp({ pool, mirror: createFakeMirror(), dataDir });
    return withTestSession(app, pool);
  }

  it('uploads a TXT book, lists chapters, saves progress, and deletes it', async () => {
    const app = await makeApp();
    const txt = await fs.readFile(path.join(fixtures, 'webnovel-toc.txt'));
    const body = multipart('my-webnovel.txt', txt, 'text/plain');

    const uploaded = await app.inject({
      method: 'POST',
      url: '/library/upload',
      payload: body.payload,
      headers: body.headers,
    });
    expect(uploaded.statusCode).toBe(201);
    const book = uploaded.json();
    expect(book).toMatchObject({
      title: 'my-webnovel',
      source: 'upload',
      format: 'txt',
      gutenbergId: null,
      chapterCount: 3,
    });

    const outline = await app.inject({
      method: 'GET',
      url: `/library/books/${book.id}/chapters`,
    });
    expect(outline.statusCode).toBe(200);
    expect(outline.json().chapters.map((c: { title: string }) => c.title)).toEqual([
      'Chapter 1 The Letter',
      'Chapter 2 The Storm',
      'Chapter 3 The Harbor',
    ]);

    const chapterId = outline.json().chapters[0].id;
    const chapter = await app.inject({
      method: 'GET',
      url: `/library/books/${book.id}/chapters/${chapterId}`,
    });
    expect(chapter.statusCode).toBe(200);
    expect(chapter.json()).toMatchObject({
      id: chapterId,
      number: 1,
      title: 'Chapter 1 The Letter',
    });
    expect(chapter.json().content).toContain('grandmother');

    const noProgress = await app.inject({
      method: 'GET',
      url: `/library/books/${book.id}/progress`,
    });
    expect(noProgress.statusCode).toBe(200);
    expect(noProgress.json()).toBeNull();

    const saved = await app.inject({
      method: 'PUT',
      url: `/library/books/${book.id}/progress`,
      payload: { chapterId, scrollFraction: 0.42 },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      chapterId,
      chapterNumber: 1,
      scrollFraction: 0.42,
    });

    const progress = await app.inject({
      method: 'GET',
      url: `/library/books/${book.id}/progress`,
    });
    expect(progress.json()).toMatchObject({ chapterId, scrollFraction: 0.42 });

    const list = await app.inject({ method: 'GET', url: '/library/books' });
    expect(list.json().items[0]).toMatchObject({
      id: book.id,
      source: 'upload',
      chapterCount: 3,
    });
    expect(list.json().items[0].progress.chapterId).toBe(chapterId);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/library/books/${book.id}`,
    });
    expect(removed.statusCode).toBe(204);

    const afterDelete = await app.inject({
      method: 'GET',
      url: `/library/books/${book.id}/chapters`,
    });
    expect(afterDelete.statusCode).toBe(404);
    const files = await fs.readdir(path.join(dataDir, 'books')).catch(() => []);
    expect(files).toEqual([]);
    await app.close();
  });

  it('uploads an EPUB book and parses its chapters', async () => {
    const app = await makeApp();
    const epub = await fs.readFile(path.join(fixtures, 'webnovel-toc.epub'));
    const body = multipart('my-webnovel.epub', epub, 'application/epub+zip');

    const uploaded = await app.inject({
      method: 'POST',
      url: '/library/upload',
      payload: body.payload,
      headers: body.headers,
    });
    expect(uploaded.statusCode).toBe(201);
    expect(uploaded.json()).toMatchObject({
      format: 'epub',
      source: 'upload',
      chapterCount: 3,
    });

    const outline = await app.inject({
      method: 'GET',
      url: `/library/books/${uploaded.json().id}/chapters`,
    });
    expect(outline.json().chapters).toHaveLength(3);
    await app.close();
  });

  it('rejects unsupported extensions and invalid progress payloads', async () => {
    const app = await makeApp();
    const pdf = multipart('notes.pdf', Buffer.from('%PDF-1.4'), 'application/pdf');
    const badUpload = await app.inject({
      method: 'POST',
      url: '/library/upload',
      payload: pdf.payload,
      headers: pdf.headers,
    });
    expect(badUpload.statusCode).toBe(400);
    expect(badUpload.json().error.code).toBe('VALIDATION_ERROR');

    const txt = await fs.readFile(path.join(fixtures, 'webnovel-toc.txt'));
    const body = multipart('book.txt', txt, 'text/plain');
    const uploaded = await app.inject({
      method: 'POST',
      url: '/library/upload',
      payload: body.payload,
      headers: body.headers,
    });
    const bookId = uploaded.json().id;
    const outline = await app.inject({ method: 'GET', url: `/library/books/${bookId}/chapters` });
    const chapterId = outline.json().chapters[0].id;

    const invalid = await app.inject({
      method: 'PUT',
      url: `/library/books/${bookId}/progress`,
      payload: { chapterId, scrollFraction: 1.5 },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe('VALIDATION_ERROR');

    const badChapter = await app.inject({
      method: 'PUT',
      url: `/library/books/${bookId}/progress`,
      payload: { chapterId: '00000000-0000-4000-8000-000000000999', scrollFraction: 0.5 },
    });
    expect(badChapter.statusCode).toBe(404);
    expect(badChapter.json().error.code).toBe('CHAPTER_NOT_FOUND');
    await app.close();
  });

  it('rejects uploads larger than 25 MB and EPUBs over 100 MB unzipped', async () => {
    const app = await makeApp();

    const bigTxt = Buffer.alloc(MAX_UPLOAD_BYTES + 10, 0x61);
    const body = multipart('too-big.txt', bigTxt, 'text/plain');
    const tooBig = await app.inject({
      method: 'POST',
      url: '/library/upload',
      payload: body.payload,
      headers: body.headers,
    });
    expect(tooBig.statusCode).toBe(413);
    expect(tooBig.json().error.code).toBe('FILE_TOO_LARGE');

    const zip = new AdmZip();
    zip.addFile('huge.bin', Buffer.alloc(101 * 1024 * 1024));
    const bomb = multipart('bomb.epub', zip.toBuffer(), 'application/epub+zip');
    const tooBigUnzipped = await app.inject({
      method: 'POST',
      url: '/library/upload',
      payload: bomb.payload,
      headers: bomb.headers,
    });
    expect(tooBigUnzipped.statusCode).toBe(413);
    expect(tooBigUnzipped.json().error.code).toBe('FILE_TOO_LARGE');

    const count = await pool.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM books');
    expect(count.rows[0].count).toBe(0);
    await app.close();
  });

  it('makes an M1-imported Gutenberg book readable by parsing chapters lazily', async () => {
    const realEpub = await fs.readFile(path.join(fixtures, 'real/pg1342.epub'));
    const mirror = createFakeMirror({ epub: realEpub });
    const app = await withTestSession(await buildApp({ pool, mirror, dataDir }), pool);
    await pool.query(
      `INSERT INTO gutenberg_catalog (gutenberg_id, title, authors, language)
       VALUES (1342, 'Pride and Prejudice', 'Austen, Jane, 1775-1817', 'en')`,
    );

    const imported = await app.inject({
      method: 'POST',
      url: '/library/books',
      payload: { gutenbergId: 1342 },
    });
    expect(imported.statusCode).toBe(201);

    const outline = await app.inject({
      method: 'GET',
      url: `/library/books/${imported.json().id}/chapters`,
    });
    expect(outline.statusCode).toBe(200);
    expect(outline.json().chapters.length).toBeGreaterThan(50);

    const chapterId = outline.json().chapters.find((c: { number: number }) => c.number === 1).id;
    const content = await app.inject({
      method: 'GET',
      url: `/library/books/${imported.json().id}/chapters/${chapterId}`,
    });
    expect(content.json().content.length).toBeGreaterThan(100);
    await app.close();
  });
});
