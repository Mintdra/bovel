import { z } from 'zod';

export const credentialsSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(200),
  })
  .strict();

export const settingsSchema = z
  .object({
    allowRegistration: z.boolean(),
  })
  .strict();
