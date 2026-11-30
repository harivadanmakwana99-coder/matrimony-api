import type { ErrorRequestHandler, RequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { ERROR_CODES, type ApiErrorBody } from '@/shared';
import { AppError } from '@/lib/errors';
import type { Logger } from '@/lib/logger';

export const notFoundHandler: RequestHandler = (_req, res) => {
  const body: ApiErrorBody = { error: { code: ERROR_CODES.NOT_FOUND, message: 'Route not found' } };
  res.status(404).json(body);
};

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    let status = 500;
    let body: ApiErrorBody = {
      error: { code: ERROR_CODES.INTERNAL_ERROR, message: 'Something went wrong' },
    };

    if (err instanceof AppError) {
      status = err.status;
      body = { error: { code: err.code, message: err.message, details: err.details } };
    } else if (err instanceof ZodError) {
      status = 400;
      body = {
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid request',
          details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      };
    } else if (err instanceof multer.MulterError) {
      status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      body = {
        error: {
          code: err.code === 'LIMIT_FILE_SIZE' ? ERROR_CODES.FILE_TOO_LARGE : ERROR_CODES.VALIDATION_ERROR,
          message: err.message,
        },
      };
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      body = { error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Malformed JSON' } };
    } else if (err?.type === 'entity.too.large') {
      status = 413;
      body = { error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Payload too large' } };
    }

    if (status >= 500) {
      (req.log ?? logger).error({ err }, 'Unhandled error');
    }
    res.status(status).json(body);
  };
}
