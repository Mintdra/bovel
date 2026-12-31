import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerErrorHandlers } from './lib/errors';
import type { MirrorClient } from './mirror/types';
import { registerAuthRoutes } from './routes/auth';
import { registerGutenbergRoutes } from './routes/gutenberg';
import { registerHealthRoutes } from './routes/health';
import { registerLibraryRoutes } from './routes/library';
import { registerWritingRoutes } from './routes/writing';
import { type AuthService, createAuthService } from './services/auth';
import { type CatalogService, createCatalogService } from './services/catalog';
import { createLibraryService, type LibraryService } from './services/library';
import { MAX_UPLOAD_BYTES } from './services/parse';
import { createWritingService, type WritingService } from './services/writing';

export interface AppDeps {
  pool: Pool;
  mirror: MirrorClient;
  dataDir: string;
  catalog?: CatalogService;
  library?: LibraryService;
  auth?: AuthService;
  writing?: WritingService;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const auth = deps.auth ?? createAuthService({ pool: deps.pool });
  const catalog = deps.catalog ?? createCatalogService({ pool: deps.pool, mirror: deps.mirror });
  const library =
    deps.library ??
    createLibraryService({ pool: deps.pool, mirror: deps.mirror, dataDir: deps.dataDir });
  const writing = deps.writing ?? createWritingService({ pool: deps.pool });

  await app.register(cookie);
  await app.register(multipart, {
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  });

  registerErrorHandlers(app);
  registerHealthRoutes(app, { pool: deps.pool, auth });
  registerAuthRoutes(app, { auth });
  registerGutenbergRoutes(app, { catalog, auth });
  registerLibraryRoutes(app, { library, auth });
  registerWritingRoutes(app, { writing, auth });

  return app;
}
