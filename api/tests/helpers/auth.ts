import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, InjectOptions } from 'fastify';
import type { Pool } from 'pg';
import { SESSION_COOKIE_NAME } from '../../src/services/auth';

export const DEFAULT_USER_ID = '00000000-0000-4000-8000-000000000001';

export async function createSessionToken(
  pool: Pool,
  userId: string = DEFAULT_USER_ID,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(token).digest('hex');
  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '30 days')`,
    [userId, hash],
  );
  return token;
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE_NAME}=${token}`;
}

export async function withTestSession(app: FastifyInstance, pool: Pool): Promise<FastifyInstance> {
  const token = await createSessionToken(pool);
  const originalInject = app.inject.bind(app);
  app.inject = ((opts: InjectOptions) => {
    return originalInject({
      ...opts,
      headers: { ...(opts.headers ?? {}), cookie: sessionCookie(token) },
    });
  }) as unknown as typeof app.inject;
  return app;
}
