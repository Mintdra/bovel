import { buildApp } from './app';
import { loadConfig } from './config';
import { runMigrations } from './db/migrate';
import { createPool } from './db/pool';
import { createHttpMirrorClient } from './mirror/client';
import { createCatalogService } from './services/catalog';

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);

  await runMigrations(pool);

  const mirror = createHttpMirrorClient({
    mirrorUrls: config.mirrorUrls,
    catalogTimeoutMs: config.catalogTimeoutMs,
    bookTimeoutMs: config.bookTimeoutMs,
  });
  const catalog = createCatalogService({ pool, mirror });

  const app = await buildApp({
    pool,
    mirror,
    dataDir: config.dataDir,
    catalog,
  });

  await app.listen({ host: '0.0.0.0', port: config.port });
  void catalog.loadIfEmpty();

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
