import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { buildApp } from '../src/app';
import { createTestPool, prepareTestDb, resetTestDb } from './helpers/db';
import { createSessionToken, sessionCookie } from './helpers/auth';
import { createFakeMirror } from './helpers/fakeMirror';

const DEFAULT_USER_ID = '00000000-0000-4000-8000-000000000001';

describe('health and identity routes', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = createTestPool();
    await prepareTestDb(pool);
    await resetTestDb(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('GET /health returns ok', async () => {
    const app = await buildApp({ pool, mirror: createFakeMirror(), dataDir: process.cwd() });
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('GET /ready returns ready when the database answers', async () => {
    const app = await buildApp({ pool, mirror: createFakeMirror(), dataDir: process.cwd() });
    const response = await app.inject({ method: 'GET', url: '/ready' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ready', checks: { database: 'ok' } });
    await app.close();
  });

  it('GET /ready returns 503 not_ready when the database is unavailable', async () => {
    const brokenPool = {
      query: async () => {
        throw new Error('connection refused');
      },
    } as unknown as Pool;
    const app = await buildApp({
      pool: brokenPool,
      mirror: createFakeMirror(),
      dataDir: process.cwd(),
    });
    const response = await app.inject({ method: 'GET', url: '/ready' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'not_ready', checks: { database: 'unavailable' } });
    await app.close();
  });

  it('GET /me requires a session', async () => {
    const app = await buildApp({ pool, mirror: createFakeMirror(), dataDir: process.cwd() });
    const response = await app.inject({ method: 'GET', url: '/me' });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHENTICATED');
    await app.close();
  });

  it('GET /me returns the signed-in user', async () => {
    await resetTestDb(pool);
    const token = await createSessionToken(pool);
    const app = await buildApp({ pool, mirror: createFakeMirror(), dataDir: process.cwd() });
    const response = await app.inject({
      method: 'GET',
      url: '/me',
      headers: { cookie: sessionCookie(token) },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: DEFAULT_USER_ID,
      email: null,
      displayName: 'Local Reader',
    });
    await app.close();
  });
});
