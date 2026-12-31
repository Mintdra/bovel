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
