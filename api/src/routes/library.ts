import type { FastifyInstance } from 'fastify';
import { importBookSchema, libraryListSchema } from '../schemas/library';
import type { LibraryService } from '../services/library';

export function registerLibraryRoutes(
  app: FastifyInstance,
  { library }: { library: LibraryService },
): void {
  app.get('/library/books', async (request) => {
    const params = libraryListSchema.parse(request.query);
    return library.list(params.page, params.pageSize);
  });

  app.post('/library/books', async (request, reply) => {
    const body = importBookSchema.parse(request.body);
    const book = await library.importBook(body.gutenbergId);
    return reply.code(201).send(book);
  });
}
