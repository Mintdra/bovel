import type { FastifyInstance } from 'fastify';
import { searchSchema } from '../schemas/gutenberg';
import type { CatalogService } from '../services/catalog';

export function registerGutenbergRoutes(
  app: FastifyInstance,
  { catalog }: { catalog: CatalogService },
): void {
  app.get('/gutenberg/catalog', async () => {
    return catalog.getStatus();
  });

  app.post('/gutenberg/catalog/refresh', async () => {
    return catalog.refresh();
  });

  app.get('/gutenberg/search', async (request) => {
    const params = searchSchema.parse(request.query);
    return catalog.search(params);
  });
}
