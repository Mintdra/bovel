import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export const ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  REGISTRATION_DISABLED: 403,
  BOOK_NOT_FOUND: 404,
  CHAPTER_NOT_FOUND: 404,
  NOT_FOUND: 404,
  FILE_TOO_LARGE: 413,
  ALREADY_IN_LIBRARY: 409,
  EMAIL_IN_USE: 409,
  REFRESH_IN_PROGRESS: 409,
  DOWNLOAD_FAILED: 502,
  CATALOG_REFRESH_FAILED: 502,
  CATALOG_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = ERROR_STATUS[code];
    this.details = details;
  }
}

export function errorBody(code: string, message: string, details?: unknown) {
  const error: Record<string, unknown> = { code, message };
  if (details !== undefined) {
    error.details = details;
  }
  return { error };
}

export function registerErrorHandlers(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send(errorBody('NOT_FOUND', 'Route not found.'));
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send(errorBody(error.code, error.message, error.details));
    }

    if (error instanceof ZodError) {
      return reply
        .code(400)
        .send(errorBody('VALIDATION_ERROR', 'Invalid request data.', error.issues));
    }

    const fastifyError = error as { code?: string; statusCode?: number; message?: string };
    if (fastifyError.code === 'FST_REQ_FILE_TOO_LARGE' || fastifyError.statusCode === 413) {
      return reply.code(413).send(errorBody('FILE_TOO_LARGE', 'File is larger than 25 MB.'));
    }

    if (fastifyError.statusCode === 400) {
      return reply
        .code(400)
        .send(errorBody('VALIDATION_ERROR', fastifyError.message ?? 'Invalid request.'));
    }

    if ((error as { validation?: unknown }).validation) {
      const message = fastifyError.message ?? 'Invalid request.';
      return reply.code(400).send(errorBody('VALIDATION_ERROR', message));
    }

    request.log.error(error);
    return reply.code(500).send(errorBody('INTERNAL_ERROR', 'Something went wrong.'));
  });
}
