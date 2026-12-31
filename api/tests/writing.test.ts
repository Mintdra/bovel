import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { FONT_FAMILIES, FONT_SIZES } from '../src/lib/tiptap';
import { withTestSession } from './helpers/auth';
import { createTestPool, prepareTestDb, resetTestDb } from './helpers/db';
import { createFakeMirror } from './helpers/fakeMirror';

function fullToolbarDoc() {
  const fontFamilyNodes = FONT_FAMILIES.map((fontFamily) => ({
    type: 'text',
    text: ` ${fontFamily}`,
    marks: [{ type: 'textStyle', attrs: { fontFamily, fontSize: null } }],
  }));
  const fontSizeNodes = FONT_SIZES.map((fontSize) => ({
    type: 'text',
    text: ` ${fontSize}`,
    marks: [{ type: 'textStyle', attrs: { fontFamily: null, fontSize } }],
  }));
  return {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 1, textAlign: 'center' },
        content: [{ type: 'text', text: 'Book title' }],
      },
      {
        type: 'paragraph',
        attrs: { textAlign: 'justify' },
        content: [
          { type: 'text', text: 'Bold', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' Italic', marks: [{ type: 'italic' }] },
          { type: 'text', text: ' Under', marks: [{ type: 'underline' }] },
          ...fontFamilyNodes,
          ...fontSizeNodes,
          { type: 'hardBreak' },
          { type: 'text', text: 'Second line' },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 2, textAlign: 'left' },
        content: [{ type: 'text', text: 'Heading two' }],
      },
      {
        type: 'heading',
        attrs: { level: 3, textAlign: 'right' },
        content: [{ type: 'text', text: 'Heading three' }],
      },
      {
        type: 'paragraph',
        attrs: { textAlign: 'center' },
        content: [{ type: 'text', text: 'Centered paragraph' }],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bullet item' }] }],
          },
        ],
      },
      {
        type: 'orderedList',
        attrs: { start: 1, type: null },
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Numbered item' }] }],
          },
        ],
      },
    ],
  };
}

describe('writing editor API and validation', () => {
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

  async function makeApp() {
    const app = await buildApp({
      pool,
      mirror: createFakeMirror(),
      dataDir: process.cwd(),
    });
    return withTestSession(app, pool);
  }

  it('requires sign-in for writing routes', async () => {
    const app = await buildApp({
      pool,
      mirror: createFakeMirror(),
      dataDir: process.cwd(),
    });
    const response = await app.inject({ method: 'GET', url: '/writing/books' });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('creates, renames, reorders, deletes chapters and deletes a book', async () => {
    const app = await makeApp();

    const created = await app.inject({
      method: 'POST',
      url: '/writing/books',
      payload: { title: 'My Novel' },
    });
    expect(created.statusCode).toBe(201);
    const bookId = created.json().id as string;

    const list = await app.inject({ method: 'GET', url: '/writing/books' });
    expect(list.json().items).toHaveLength(1);
    expect(list.json().items[0].title).toBe('My Novel');

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/writing/books/${bookId}`,
      payload: { title: 'My Better Novel' },
    });
    expect(renamed.json().title).toBe('My Better Novel');

    const c1 = await app.inject({
      method: 'POST',
      url: `/writing/books/${bookId}/chapters`,
      payload: { title: 'One' },
    });
    const c2 = await app.inject({
      method: 'POST',
      url: `/writing/books/${bookId}/chapters`,
      payload: { title: 'Two' },
    });
    const c3 = await app.inject({
      method: 'POST',
      url: `/writing/books/${bookId}/chapters`,
      payload: { title: 'Three' },
    });
    expect(c1.statusCode).toBe(201);
    expect(c2.json().number).toBe(2);
    expect(c3.json().number).toBe(3);
    expect(c1.json().contentJson).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph' }],
    });

    const outline = await app.inject({ method: 'GET', url: `/writing/books/${bookId}` });
    expect(outline.json().chapters.map((c: { title: string }) => c.title)).toEqual([
      'One',
      'Two',
      'Three',
    ]);

    const reordered = await app.inject({
      method: 'PUT',
      url: `/writing/books/${bookId}/chapters/order`,
      payload: { chapterIds: [c3.json().id, c1.json().id, c2.json().id] },
    });
    expect(reordered.statusCode).toBe(200);
    expect(reordered.json().chapters.map((c: { title: string }) => c.title)).toEqual([
      'Three',
      'One',
      'Two',
    ]);
    expect(reordered.json().chapters.map((c: { number: number }) => c.number)).toEqual([1, 2, 3]);

    const badOrder = await app.inject({
      method: 'PUT',
      url: `/writing/books/${bookId}/chapters/order`,
      payload: { chapterIds: [c3.json().id] },
    });
    expect(badOrder.statusCode).toBe(400);

    const deletedChapter = await app.inject({
      method: 'DELETE',
      url: `/writing/books/${bookId}/chapters/${c1.json().id}`,
    });
    expect(deletedChapter.statusCode).toBe(204);
    const afterDelete = await app.inject({ method: 'GET', url: `/writing/books/${bookId}` });
    expect(afterDelete.json().chapters.map((c: { title: string }) => c.title)).toEqual([
      'Three',
      'Two',
    ]);
    expect(afterDelete.json().chapters.map((c: { number: number }) => c.number)).toEqual([1, 2]);

    const deletedBook = await app.inject({ method: 'DELETE', url: `/writing/books/${bookId}` });
    expect(deletedBook.statusCode).toBe(204);
    const empty = await app.inject({ method: 'GET', url: '/writing/books' });
    expect(empty.json().items).toEqual([]);
    await app.close();
  });

  it('saves a document using every toolbar button and reads it back', async () => {
    const app = await makeApp();
    const book = await app.inject({
      method: 'POST',
      url: '/writing/books',
      payload: { title: 'Toolbar Test' },
    });
    const bookId = book.json().id;
    const chapter = await app.inject({
      method: 'POST',
      url: `/writing/books/${bookId}/chapters`,
      payload: { title: 'All Tools' },
    });
    const chapterId = chapter.json().id;
    const doc = fullToolbarDoc();

    const saved = await app.inject({
      method: 'PUT',
      url: `/writing/books/${bookId}/chapters/${chapterId}`,
      payload: { title: 'All Tools Saved', contentJson: doc },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ id: chapterId, number: 1, title: 'All Tools Saved' });
    expect(saved.json().contentJson).toEqual(doc);

    const loaded = await app.inject({
      method: 'GET',
      url: `/writing/books/${bookId}/chapters/${chapterId}`,
    });
    expect(loaded.json().contentJson).toEqual(doc);

    const reader = await app.inject({
      method: 'GET',
      url: `/library/books/${bookId}/chapters/${chapterId}`,
    });
    expect(reader.statusCode).toBe(200);
    expect(reader.json().contentJson).toEqual(doc);
    expect(reader.json().content).toBe('');

    const outline = await app.inject({ method: 'GET', url: `/library/books/${bookId}/chapters` });
    expect(outline.json().book.source).toBe('authored');
    await app.close();
  });

  it('rejects invalid Tiptap JSON with 400 VALIDATION_ERROR', async () => {
    const app = await makeApp();
    const book = await app.inject({
      method: 'POST',
      url: '/writing/books',
      payload: { title: 'Invalid Test' },
    });
    const bookId = book.json().id;
    const chapter = await app.inject({
      method: 'POST',
      url: `/writing/books/${bookId}/chapters`,
      payload: { title: 'Chapter' },
    });
    const chapterId = chapter.json().id;
    const paragraph = (content: unknown[]) => ({ type: 'paragraph', content });

    const invalidDocs = [
      { type: 'doc', content: [{ type: 'codeBlock', content: [] }] },
      {
        type: 'doc',
        content: [paragraph([{ type: 'text', text: 'x', marks: [{ type: 'strike' }] }])],
      },
      {
        type: 'doc',
        content: [
          paragraph([
            {
              type: 'text',
              text: 'x',
              marks: [{ type: 'textStyle', attrs: { fontFamily: 'Comic Sans MS' } }],
            },
          ]),
        ],
      },
      {
        type: 'doc',
        content: [
          paragraph([
            {
              type: 'text',
              text: 'x',
              marks: [{ type: 'textStyle', attrs: { fontSize: '13px' } }],
            },
          ]),
        ],
      },
      {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 4 },
            content: [{ type: 'text', text: 'Too deep' }],
          },
        ],
      },
      {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { textAlign: 'top' } }],
      },
      {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { textAlign: 'left', color: 'red' } }],
      },
      {
        type: 'doc',
        content: [
          paragraph([
            {
              type: 'text',
              text: 'x',
              marks: [{ type: 'textStyle', attrs: { fontFamily: null, fontSize: null } }],
            },
          ]),
        ],
      },
    ];

    for (const invalid of invalidDocs) {
      const response = await app.inject({
        method: 'PUT',
        url: `/writing/books/${bookId}/chapters/${chapterId}`,
        payload: { title: 'Bad', contentJson: invalid },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }
    await app.close();
  });

  it('exports plain TXT with formatting dropped', async () => {
    const app = await makeApp();
    const book = await app.inject({
      method: 'POST',
      url: '/writing/books',
      payload: { title: 'Export Book' },
    });
    const bookId = book.json().id;
    const chapter = await app.inject({
      method: 'POST',
      url: `/writing/books/${bookId}/chapters`,
      payload: { title: 'First Chapter' },
    });
    await app.inject({
      method: 'PUT',
      url: `/writing/books/${bookId}/chapters/${chapter.json().id}`,
      payload: {
        title: 'First Chapter',
        contentJson: {
          type: 'doc',
          content: [
            {
              type: 'heading',
              attrs: { level: 1 },
              content: [{ type: 'text', text: 'Chapter Heading' }],
            },
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Hello', marks: [{ type: 'bold' }] },
                { type: 'hardBreak' },
                { type: 'text', text: 'World', marks: [{ type: 'italic' }] },
              ],
            },
            {
              type: 'bulletList',
              content: [
                {
                  type: 'listItem',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bullet' }] }],
                },
              ],
            },
            {
              type: 'orderedList',
              attrs: { start: 1, type: null },
              content: [
                {
                  type: 'listItem',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Numbered' }] }],
                },
              ],
            },
          ],
        },
      },
    });

    const exported = await app.inject({ method: 'GET', url: `/writing/books/${bookId}/export` });
    expect(exported.statusCode).toBe(200);
    expect(exported.headers['content-type']).toContain('text/plain');
    expect(exported.headers['content-disposition']).toContain('Export Book.txt');
    expect(exported.body).toContain('First Chapter');
    expect(exported.body).toContain('Chapter Heading');
    expect(exported.body).toContain('Hello\nWorld');
    expect(exported.body).toContain('- Bullet');
    expect(exported.body).toContain('1. Numbered');
    expect(exported.body).not.toContain('**');
    expect(exported.body).not.toContain('<');
    await app.close();
  });

  it('keeps authored books private to their owner', async () => {
    const app = await buildApp({
      pool,
      mirror: createFakeMirror(),
      dataDir: process.cwd(),
    });
    const first = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'writer@example.com', password: 'password123' },
    });
    const firstCookie = String(first.headers['set-cookie']).split(';')[0];
    const book = await app.inject({
      method: 'POST',
      url: '/writing/books',
      headers: { cookie: firstCookie },
      payload: { title: 'Private Draft' },
    });
    const bookId = book.json().id;

    const second = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'other@example.com', password: 'password123' },
    });
    const secondCookie = String(second.headers['set-cookie']).split(';')[0];

    const secondList = await app.inject({
      method: 'GET',
      url: '/writing/books',
      headers: { cookie: secondCookie },
    });
    expect(secondList.json().items).toEqual([]);

    const stolen = await app.inject({
      method: 'GET',
      url: `/writing/books/${bookId}`,
      headers: { cookie: secondCookie },
    });
    expect(stolen.statusCode).toBe(404);

    const stolenExport = await app.inject({
      method: 'GET',
      url: `/writing/books/${bookId}/export`,
      headers: { cookie: secondCookie },
    });
    expect(stolenExport.statusCode).toBe(404);
    await app.close();
  });
});
