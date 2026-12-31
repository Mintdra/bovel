import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

const defaultMigrationsDir = path.resolve(__dirname, '../../migrations');

export async function runMigrations(
  pool: Pool,
  migrationsDir: string = defaultMigrationsDir,
): Promise<string[]> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`,
  );

  const files = (await fs.readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort();

  const appliedResult = await pool.query<{ id: string }>('SELECT id FROM schema_migrations');
  const applied = new Set(appliedResult.rows.map((row) => row.id));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }

    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file]);
      await client.query('COMMIT');
      newlyApplied.push(file);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  return newlyApplied;
}
