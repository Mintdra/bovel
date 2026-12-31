import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../lib/errors';
import { credentialsSchema, settingsSchema } from '../schemas/auth';
import { type AuthService, type AuthUser, SESSION_COOKIE_NAME } from '../services/auth';

const COOKIE_OPTIONS = {
  path: '/',
  httpOnly: true,
  sameSite: 'lax' as const,
  maxAge: 60 * 60 * 24 * 30,
  secure: false,
};

export function getSessionToken(request: FastifyRequest): string | undefined {
  return request.cookies?.[SESSION_COOKIE_NAME];
}

export async function requireUser(auth: AuthService, request: FastifyRequest): Promise<AuthUser> {
  const user = await auth.authenticate(getSessionToken(request));
  if (!user) {
    throw new AppError('UNAUTHENTICATED', 'Please sign in to continue.');
  }
  return user;
}

export async function optionalUser(
  auth: AuthService,
  request: FastifyRequest,
): Promise<AuthUser | null> {
  return auth.authenticate(getSessionToken(request));
}

function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, COOKIE_OPTIONS);
}

export function registerAuthRoutes(app: FastifyInstance, { auth }: { auth: AuthService }): void {
  app.post('/auth/register', async (request, reply) => {
    const body = credentialsSchema.parse(request.body);
    const result = await auth.register(body.email, body.password);
    setSessionCookie(reply, result.token);
    return reply.code(201).send(result.user);
  });

  app.post('/auth/login', async (request, reply) => {
    const body = credentialsSchema.parse(request.body);
    const result = await auth.login(body.email, body.password);
    setSessionCookie(reply, result.token);
    return reply.send(result.user);
  });

  app.post('/auth/logout', async (request, reply) => {
    await auth.logout(getSessionToken(request));
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.code(204).send();
  });

  app.get('/auth/config', async () => {
    return { registrationEnabled: await auth.getRegistrationEnabled() };
  });

  app.put('/auth/settings', async (request) => {
    await requireUser(auth, request);
    const body = settingsSchema.parse(request.body);
    const registrationEnabled = await auth.setRegistrationEnabled(body.allowRegistration);
    return { registrationEnabled };
  });
}
