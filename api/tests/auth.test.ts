import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createAuthService } from '../src/services/auth';
import { createSessionToken, sessionCookie } from './helpers/auth';
import { createTestPool, prepareTestDb, resetTestDb } from './helpers/db';
import { createFakeMirror } from './helpers/fakeMirror';

const DEFAULT_USER_ID = '00000000-0000-4000-8000-000000000001';

function extractSessionCookie(response: { headers: Record<string, unknown> }): string {
  const raw = response.headers['set-cookie'];
  const value = Array.isArray(raw) ? String(raw[0]) : typeof raw === 'string' ? raw : '';
  const match = /bovel_session=([^;]+)/.exec(value);
  if (!match) {
    throw new Error('No session cookie in response');
  }
  return `bovel_session=${match[1]}`;
}

describe('auth, sessions, claim, and registration setting', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = createTestPool();
    await prepareTestDb(pool);
  });

  beforeEach(async () => {
    await resetTestDb(pool);
  });

  afterAll(async () => {
    await resetTestDb(pool);
    await pool.end();
  });

  async function makeApp(registrationEnv?: string) {
    return buildApp({
      pool,
      mirror: createFakeMirror(),
      dataDir: process.cwd(),
      auth: createAuthService({ pool, registrationEnv }),
    });
  }

  it('registers, sets an HttpOnly session cookie, and logs out', async () => {
    const app = await makeApp();

    const config = await app.inject({ method: 'GET', url: '/auth/config' });
    expect(config.json()).toEqual({ registrationEnabled: true });

    const registered = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'Reader@Example.com', password: 'password123' },
    });
    expect(registered.statusCode).toBe(201);
    expect(registered.json()).toMatchObject({
      email: 'reader@example.com',
      displayName: 'reader',
    });
    expect(registered.headers['set-cookie']).toContain('HttpOnly');
    const cookie = extractSessionCookie(registered);

    const me = await app.inject({ method: 'GET', url: '/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().email).toBe('reader@example.com');

    const logout = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie } });
    expect(logout.statusCode).toBe(204);

    const afterLogout = await app.inject({ method: 'GET', url: '/me', headers: { cookie } });
    expect(afterLogout.statusCode).toBe(401);
    await app.close();
  });

  it('logs in with email and password and rejects bad credentials', async () => {
    const app = await makeApp();
    await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'reader@example.com', password: 'password123' },
    });

    const ok = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'READER@example.com', password: 'password123' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().email).toBe('reader@example.com');
    expect(ok.headers['set-cookie']).toContain('bovel_session=');

    const wrong = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'reader@example.com', password: 'wrongpassword' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error.code).toBe('INVALID_CREDENTIALS');
    await app.close();
  });

  it('validates credentials and rejects duplicate email', async () => {
    const app = await makeApp();

    const badEmail = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'not-an-email', password: 'password123' },
    });
    expect(badEmail.statusCode).toBe(400);

    const shortPassword = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'reader@example.com', password: 'short' },
    });
    expect(shortPassword.statusCode).toBe(400);

    await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'reader@example.com', password: 'password123' },
    });
    const duplicate = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'reader@example.com', password: 'password456' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe('EMAIL_IN_USE');
    await app.close();
  });

  it('requires authentication for library routes', async () => {
    const app = await makeApp();
    for (const request of [
      { method: 'GET' as const, url: '/library/books' },
      { method: 'POST' as const, url: '/library/books', payload: { gutenbergId: 1342 } },
      { method: 'POST' as const, url: '/library/upload' },
    ]) {
      const response = await app.inject(request);
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe('UNAUTHENTICATED');
    }
    await app.close();
  });

  it('first registered user claims default books and progress, then default user is disabled', async () => {
    const defaultToken = await createSessionToken(pool);
    const book = await pool.query<{ id: string }>(
      `INSERT INTO books
       (user_id, gutenberg_id, title, authors, language, format, source, source_mirror, file_path)
       VALUES ($1, 1342, 'Pride and Prejudice', 'Austen, Jane', 'en', 'epub', 'gutenberg',
               'https://gutenberg.pglaf.org', 'books/x/source.epub')
       RETURNING id`,
      [DEFAULT_USER_ID],
    );
    const chapter = await pool.query<{ id: string }>(
      `INSERT INTO chapters (book_id, chapter_number, title, content_text)
       VALUES ($1, 1, 'Chapter 1', 'Text') RETURNING id`,
      [book.rows[0].id],
    );
    await pool.query(
      `INSERT INTO reading_progress (user_id, book_id, chapter_id, scroll_fraction)
       VALUES ($1, $2, $3, 0.5)`,
      [DEFAULT_USER_ID, book.rows[0].id, chapter.rows[0].id],
    );

    const app = await makeApp();
    const registered = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'owner@example.com', password: 'password123' },
    });
    expect(registered.statusCode).toBe(201);
    const cookie = extractSessionCookie(registered);

    const defaultUser = await pool.query<{ disabled_at: Date | null }>(
      'SELECT disabled_at FROM users WHERE id = $1',
      [DEFAULT_USER_ID],
    );
    expect(defaultUser.rows[0].disabled_at).not.toBeNull();

    const oldSession = await app.inject({
      method: 'GET',
      url: '/me',
      headers: { cookie: sessionCookie(defaultToken) },
    });
    expect(oldSession.statusCode).toBe(401);

    const library = await app.inject({
      method: 'GET',
      url: '/library/books',
      headers: { cookie },
    });
    expect(library.statusCode).toBe(200);
    expect(library.json().total).toBe(1);
    expect(library.json().items[0].progress.scrollFraction).toBe(0.5);

    const progress = await app.inject({
      method: 'GET',
      url: `/library/books/${book.rows[0].id}/progress`,
      headers: { cookie },
    });
    expect(progress.json().chapterId).toBe(chapter.rows[0].id);
    await app.close();
  });

  it('toggles registration and isolates libraries between users', async () => {
    const app = await makeApp();
    const first = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'first@example.com', password: 'password123' },
    });
    const firstCookie = extractSessionCookie(first);

    const boundary = '----authBoundary';
    const uploaded = await app.inject({
      method: 'POST',
      url: '/library/upload',
      payload: Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="mine.txt"\r\nContent-Type: text/plain\r\n\r\nChapter 1\nHello from the first user.\r\n\r\n--${boundary}--\r\n`,
      ),
      headers: {
        cookie: firstCookie,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
    });
    expect(uploaded.statusCode).toBe(201);
    const bookId = uploaded.json().id as string;

    const disable = await app.inject({
      method: 'PUT',
      url: '/auth/settings',
      headers: { cookie: firstCookie },
      payload: { allowRegistration: false },
    });
    expect(disable.json()).toEqual({ registrationEnabled: false });

    const blocked = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'second@example.com', password: 'password123' },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('REGISTRATION_DISABLED');

    const enable = await app.inject({
      method: 'PUT',
      url: '/auth/settings',
      headers: { cookie: firstCookie },
      payload: { allowRegistration: true },
    });
    expect(enable.json()).toEqual({ registrationEnabled: true });

    const second = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'second@example.com', password: 'password123' },
    });
    expect(second.statusCode).toBe(201);
    const secondCookie = extractSessionCookie(second);

    const secondLibrary = await app.inject({
      method: 'GET',
      url: '/library/books',
      headers: { cookie: secondCookie },
    });
    expect(secondLibrary.json().total).toBe(0);

    const stolen = await app.inject({
      method: 'GET',
      url: `/library/books/${bookId}/chapters`,
      headers: { cookie: secondCookie },
    });
    expect(stolen.statusCode).toBe(404);
    await app.close();
  });

  it('allows registration to be disabled by environment variable', async () => {
    const app = await makeApp('false');
    const config = await app.inject({ method: 'GET', url: '/auth/config' });
    expect(config.json()).toEqual({ registrationEnabled: false });
    const blocked = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { email: 'reader@example.com', password: 'password123' },
    });
    expect(blocked.statusCode).toBe(403);
    await app.close();
  });
});
