import type { FastifyInstance } from 'fastify';
import {
  chapterOrderSchema,
  createChapterSchema,
  saveChapterSchema,
  writingBookParamsSchema,
  writingBookTitleSchema,
  writingChapterParamsSchema,
} from '../schemas/writing';
import type { AuthService } from '../services/auth';
import type { WritingService } from '../services/writing';
import { requireUser } from './auth';

export function registerWritingRoutes(
  app: FastifyInstance,
  { writing, auth }: { writing: WritingService; auth: AuthService },
): void {
  app.get('/writing/books', async (request) => {
    const user = await requireUser(auth, request);
    return writing.listBooks(user.id);
  });

  app.post('/writing/books', async (request, reply) => {
    const user = await requireUser(auth, request);
    const body = writingBookTitleSchema.parse(request.body);
    const book = await writing.createBook(user.id, body.title);
    return reply.code(201).send(book);
  });

  app.get('/writing/books/:id', async (request) => {
    const user = await requireUser(auth, request);
    const { id } = writingBookParamsSchema.parse(request.params);
    return writing.getBookOutline(user.id, id);
  });

  app.patch('/writing/books/:id', async (request) => {
    const user = await requireUser(auth, request);
    const { id } = writingBookParamsSchema.parse(request.params);
    const body = writingBookTitleSchema.parse(request.body);
    return writing.renameBook(user.id, id, body.title);
  });

  app.delete('/writing/books/:id', async (request, reply) => {
    const user = await requireUser(auth, request);
    const { id } = writingBookParamsSchema.parse(request.params);
    await writing.deleteBook(user.id, id);
    return reply.code(204).send();
  });

  app.post('/writing/books/:id/chapters', async (request, reply) => {
    const user = await requireUser(auth, request);
    const { id } = writingBookParamsSchema.parse(request.params);
    const body = createChapterSchema.parse(request.body ?? {});
    const chapter = await writing.createChapter(user.id, id, body.title);
    return reply.code(201).send(chapter);
  });

  app.put('/writing/books/:id/chapters/order', async (request) => {
    const user = await requireUser(auth, request);
    const { id } = writingBookParamsSchema.parse(request.params);
    const body = chapterOrderSchema.parse(request.body);
    const chapters = await writing.reorderChapters(user.id, id, body.chapterIds);
    return { chapters };
  });

  app.get('/writing/books/:id/chapters/:chapterId', async (request) => {
    const user = await requireUser(auth, request);
    const { id, chapterId } = writingChapterParamsSchema.parse(request.params);
    return writing.getChapter(user.id, id, chapterId);
  });

  app.put('/writing/books/:id/chapters/:chapterId', async (request) => {
    const user = await requireUser(auth, request);
    const { id, chapterId } = writingChapterParamsSchema.parse(request.params);
    const body = saveChapterSchema.parse(request.body);
    return writing.saveChapter(user.id, id, chapterId, body.title, body.contentJson);
  });

  app.delete('/writing/books/:id/chapters/:chapterId', async (request, reply) => {
    const user = await requireUser(auth, request);
    const { id, chapterId } = writingChapterParamsSchema.parse(request.params);
    await writing.deleteChapter(user.id, id, chapterId);
    return reply.code(204).send();
  });

  app.get('/writing/books/:id/export', async (request, reply) => {
    const user = await requireUser(auth, request);
    const { id } = writingBookParamsSchema.parse(request.params);
    const { filename, text } = await writing.exportBook(user.id, id);
    return reply
      .header('Content-Type', 'text/plain; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}.txt"`)
      .send(text);
  });
}
