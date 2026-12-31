import type { FastifyInstance } from 'fastify';
import { AppError } from '../lib/errors';
import {
  bookParamsSchema,
  chapterParamsSchema,
  importBookSchema,
  libraryListSchema,
  progressSchema,
} from '../schemas/library';
import type { AuthService } from '../services/auth';
import type { LibraryService } from '../services/library';
import { MAX_UPLOAD_BYTES } from '../services/parse';
import { requireUser } from './auth';

function isTooLargeError(error: unknown): boolean {
  const candidate = error as { code?: string; statusCode?: number };
  return candidate.code === 'FST_REQ_FILE_TOO_LARGE' || candidate.statusCode === 413;
}

export function registerLibraryRoutes(
  app: FastifyInstance,
  { library, auth }: { library: LibraryService; auth: AuthService },
): void {
  app.get('/library/books', async (request) => {
    const user = await requireUser(auth, request);
    const params = libraryListSchema.parse(request.query);
    return library.list(user.id, params.page, params.pageSize);
  });

  app.post('/library/books', async (request, reply) => {
    const user = await requireUser(auth, request);
    const body = importBookSchema.parse(request.body);
    const book = await library.importBook(user.id, body.gutenbergId);
    return reply.code(201).send(book);
  });

  app.post('/library/upload', async (request, reply) => {
    const user = await requireUser(auth, request);
    let part;
    try {
      part = await request.file();
    } catch (error) {
      if (isTooLargeError(error)) {
        throw new AppError('FILE_TOO_LARGE', 'File is larger than 25 MB.');
      }
      throw error;
    }

    if (!part) {
      throw new AppError('VALIDATION_ERROR', 'No file was uploaded.');
    }

    let buffer: Buffer;
    try {
      buffer = await part.toBuffer();
    } catch (error) {
      if (isTooLargeError(error)) {
        throw new AppError('FILE_TOO_LARGE', 'File is larger than 25 MB.');
      }
      throw error;
    }

    if (part.file.truncated || buffer.length > MAX_UPLOAD_BYTES) {
      throw new AppError('FILE_TOO_LARGE', 'File is larger than 25 MB.');
    }

    const book = await library.uploadBook(user.id, part.filename, buffer);
    return reply.code(201).send(book);
  });

  app.get('/library/books/:id/chapters', async (request) => {
    const user = await requireUser(auth, request);
    const { id } = bookParamsSchema.parse(request.params);
    return library.getBookOutline(user.id, id);
  });

  app.get('/library/books/:id/chapters/:chapterId', async (request) => {
    const user = await requireUser(auth, request);
    const { id, chapterId } = chapterParamsSchema.parse(request.params);
    return library.getChapterContent(user.id, id, chapterId);
  });

  app.get('/library/books/:id/progress', async (request) => {
    const user = await requireUser(auth, request);
    const { id } = bookParamsSchema.parse(request.params);
    return library.getProgress(user.id, id);
  });

  app.put('/library/books/:id/progress', async (request) => {
    const user = await requireUser(auth, request);
    const { id } = bookParamsSchema.parse(request.params);
    const body = progressSchema.parse(request.body);
    return library.saveProgress(user.id, id, body.chapterId, body.scrollFraction);
  });

  app.delete('/library/books/:id', async (request, reply) => {
    const user = await requireUser(auth, request);
    const { id } = bookParamsSchema.parse(request.params);
    await library.deleteBook(user.id, id);
    return reply.code(204).send();
  });
}
