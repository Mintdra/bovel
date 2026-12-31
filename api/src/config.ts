export interface AppConfig {
  port: number;
  databaseUrl: string;
  dataDir: string;
  mirrorUrls: string[];
  catalogTimeoutMs: number;
  bookTimeoutMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(env.PORT ?? '3001');
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`Invalid PORT: ${env.PORT}`);
  }

  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const mirrorUrls = (env.GUTENBERG_MIRROR_URLS ?? 'https://gutenberg.pglaf.org')
    .split(',')
    .map((url) => url.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return {
    port,
    databaseUrl,
    dataDir: env.DATA_DIR ?? '/app/data',
    mirrorUrls,
    catalogTimeoutMs: Number(env.CATALOG_TIMEOUT_MS ?? '120000'),
    bookTimeoutMs: Number(env.BOOK_TIMEOUT_MS ?? '30000'),
  };
}
