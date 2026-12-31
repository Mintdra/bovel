import { z } from 'zod';

export const importBookSchema = z
  .object({
    gutenbergId: z.number().int().min(1),
  })
  .strict();

export const libraryListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(20).default(20),
});

export const bookParamsSchema = z.object({
  id: z.string().uuid(),
});

export const chapterParamsSchema = z.object({
  id: z.string().uuid(),
  chapterId: z.string().uuid(),
});

export const progressSchema = z
  .object({
    chapterId: z.string().uuid(),
    scrollFraction: z.number().min(0).max(1),
  })
  .strict();
