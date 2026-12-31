import { buildApp } from './app';
import { loadConfig } from './config';
import { runMigrations } from './db/migrate';
import { createPool } from './db/pool';
import { MirrorError, type MirrorClient } from './mirror/types';

function createPlaceholderMirror(): MirrorClient {
  return {
    async fetchCatalogCsvGz() {
      throw new MirrorError('Mirror client is not wired yet.');
    },
    async fetchBookFile() {
      throw new MirrorError('Mirror client is not wired yet.');
    },
  };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);

  await runMigrations(pool);

  const app = await buildApp({
    pool,
    mirror: createPlaceholderMirror(),
    dataDir: config.dataDir,
  });

  await app.listen({ host: '0.0.0.0', port: config.port });

  const shutdown = async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
