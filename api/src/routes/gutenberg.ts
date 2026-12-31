import type { FastifyInstance } from 'fastify';
import { searchSchema } from '../schemas/gutenberg';
import type { AuthService } from '../services/auth';
import type { CatalogService } from '../services/catalog';
import { optionalUser } from './auth';

export function registerGutenbergRoutes(
  app: FastifyInstance,
  { catalog, auth }: { catalog: CatalogService; auth: AuthService },
): void {
  app.get('/gutenberg/catalog', async () => {
    return catalog.getStatus();
  });

  app.post('/gutenberg/catalog/refresh', async () => {
    return catalog.refresh();
  });

  app.get('/gutenberg/search', async (request) => {
    const params = searchSchema.parse(request.query);
    const user = await optionalUser(auth, request);
    return catalog.search({ ...params, userId: user?.id ?? null });
  });
}
