import { loadConfig } from '../config';
import { createPool } from './pool';
import { runMigrations } from './migrate';

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  try {
    const applied = await runMigrations(pool);
    for (const migration of applied) {
      console.log(`Applied migration: ${migration}`);
    }
    if (applied.length === 0) {
      console.log('No new migrations.');
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
