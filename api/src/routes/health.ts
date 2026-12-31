import type { FastifyInstance } from 'fastify';
import { AppError } from '../lib/errors';
import type { AppDeps } from '../app';

export function registerHealthRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get('/health', async () => ({ status: 'ok' }));

  app.get('/ready', async (_request, reply) => {
    try {
      await deps.pool.query('SELECT 1');
      return { status: 'ready', checks: { database: 'ok' } };
    } catch {
      return reply.code(503).send({ status: 'not_ready', checks: { database: 'unavailable' } });
    }
  });

  app.get('/me', async () => {
    const result = await deps.pool.query<{ id: string; display_name: string }>(
      `SELECT id, display_name
       FROM users
       WHERE is_default = true AND disabled_at IS NULL
       ORDER BY created_at ASC
       LIMIT 1`,
    );
    const user = result.rows[0];
    if (!user) {
      throw new AppError('INTERNAL_ERROR', 'Default local user is missing.');
    }
    return { id: user.id, displayName: user.display_name };
  });
}
