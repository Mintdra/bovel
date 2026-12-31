import { Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate';

const DEFAULT_USER_ID = '00000000-0000-4000-8000-000000000001';

export function getTestDatabaseUrl(): string {
  return process.env.TEST_DATABASE_URL ?? 'postgres://bovel:bovel@db_test:5432/bovel_test';
}

export function createTestPool(): Pool {
  return new Pool({ connectionString: getTestDatabaseUrl() });
}

export async function prepareTestDb(pool: Pool): Promise<void> {
  await runMigrations(pool);
}

export async function resetTestDb(pool: Pool): Promise<void> {
  const result = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables
     WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
    [_TESTS_TABLES],
  );

  if (result.rows.length > 0) {
    const tables = result.rows.map((row) => `"${row.tablename}"`).join(', ');
    await pool.query(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`);
  }

  await pool.query(
    `INSERT INTO users (id, display_name, is_default)
     VALUES ($1, 'Local Reader', true)
     ON CONFLICT (id) DO NOTHING`,
    [DEFAULT_USER_ID],
  );
  await pool.query(
    `INSERT INTO app_settings (key, value)
     VALUES ('allow_registration', 'true')
     ON CONFLICT (key) DO UPDATE SET value = 'true'`,
  );
}

const _TESTS_TABLES = [
  'books',
  'chapters',
  'reading_progress',
  'gutenberg_catalog',
  'catalog_meta',
  'sessions',
  'app_settings',
  'users',
];
