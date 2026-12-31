import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerErrorHandlers } from './lib/errors';
import type { MirrorClient } from './mirror/types';
import { registerHealthRoutes } from './routes/health';

export interface AppDeps {
  pool: Pool;
  mirror: MirrorClient;
  dataDir: string;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  registerErrorHandlers(app);
  registerHealthRoutes(app, deps);
  return app;
}
