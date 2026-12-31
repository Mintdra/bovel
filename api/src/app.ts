import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerErrorHandlers } from './lib/errors';
import type { MirrorClient } from './mirror/types';
import { registerGutenbergRoutes } from './routes/gutenberg';
import { registerHealthRoutes } from './routes/health';
import { registerLibraryRoutes } from './routes/library';
import { type CatalogService, createCatalogService } from './services/catalog';
import { createLibraryService, type LibraryService } from './services/library';

export interface AppDeps {
  pool: Pool;
  mirror: MirrorClient;
  dataDir: string;
  catalog?: CatalogService;
  library?: LibraryService;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const catalog = deps.catalog ?? createCatalogService({ pool: deps.pool, mirror: deps.mirror });
  const library =
    deps.library ??
    createLibraryService({ pool: deps.pool, mirror: deps.mirror, dataDir: deps.dataDir });

  registerErrorHandlers(app);
  registerHealthRoutes(app, deps);
  registerGutenbergRoutes(app, { catalog });
  registerLibraryRoutes(app, { library });

  return app;
}
