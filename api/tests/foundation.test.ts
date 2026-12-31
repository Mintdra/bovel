import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { buildApp } from '../src/app';
import { createTestPool, prepareTestDb, resetTestDb } from './helpers/db';
import { createFakeMirror } from './helpers/fakeMirror';

const DEFAULT_USER_ID = '00000000-0000-4000-8000-000000000001';

describe('foundation', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = createTestPool();
    await prepareTestDb(pool);
    await resetTestDb(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('migrations create the seeded default user', async () => {
    const result = await pool.query<{ id: string; display_name: string; is_default: boolean }>(
      'SELECT id, display_name, is_default FROM users WHERE id = $1',
      [DEFAULT_USER_ID],
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toEqual({
      id: DEFAULT_USER_ID,
      display_name: 'Local Reader',
      is_default: true,
    });
  });

  it('unknown routes return the NOT_FOUND error envelope', async () => {
    const app = await buildApp({
      pool,
      mirror: createFakeMirror(),
      dataDir: process.cwd(),
    });

    const response = await app.inject({ method: 'GET', url: '/does-not-exist' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route not found.' },
    });

    await app.close();
  });
});
