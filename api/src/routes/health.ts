import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { AuthService } from '../services/auth';
import { requireUser } from './auth';

export function registerHealthRoutes(
  app: FastifyInstance,
  { pool, auth }: { pool: Pool; auth: AuthService },
): void {
  app.get('/health', async () => ({ status: 'ok' }));

  app.get('/ready', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { status: 'ready', checks: { database: 'ok' } };
    } catch {
      return reply.code(503).send({ status: 'not_ready', checks: { database: 'unavailable' } });
    }
  });

  app.get('/me', async (request: FastifyRequest) => {
    const user = await requireUser(auth, request);
    return { id: user.id, email: user.email, displayName: user.displayName };
  });
}
