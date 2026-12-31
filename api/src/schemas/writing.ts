import { z } from 'zod';
import { tiptapDocSchema } from '../lib/tiptap';

export const writingBookTitleSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
  })
  .strict();

export const createChapterSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const saveChapterSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    contentJson: tiptapDocSchema,
  })
  .strict();

export const chapterOrderSchema = z
  .object({
    chapterIds: z.array(z.string().uuid()).min(1),
  })
  .strict();

export const writingBookParamsSchema = z.object({
  id: z.string().uuid(),
});

export const writingChapterParamsSchema = z.object({
  id: z.string().uuid(),
  chapterId: z.string().uuid(),
});
