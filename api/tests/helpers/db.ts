import { Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate';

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
    [['books', 'gutenberg_catalog', 'catalog_meta']],
  );

  if (result.rows.length === 0) {
    return;
  }

  const tables = result.rows.map((row) => `"${row.tablename}"`).join(', ');
  await pool.query(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`);
}
