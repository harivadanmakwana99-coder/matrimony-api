import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';

/**
 * Validates and REPLACES req.body with the parsed value, so unknown keys are
 * stripped and controllers only ever see sanitized, typed input.
 * ZodErrors are turned into 400 responses by the error handler.
 */
export const validateBody =
  (schema: ZodTypeAny): RequestHandler =>
  (req, _res, next) => {
    req.body = schema.parse(req.body ?? {});
    next();
  };
