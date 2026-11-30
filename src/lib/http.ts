import type { Request } from 'express';
import type { ZodTypeAny, z } from 'zod';
import type { RequestContext } from '@/modules/auth/auth.service';

export const ctxOf = (req: Request): RequestContext => ({
  ip: req.ip ?? null,
  userAgent: req.get('user-agent')?.slice(0, 512) ?? null,
});

/** Parse query params (Express 5's req.query is read-only, so we parse instead of replacing). */
export const parseQuery = <S extends ZodTypeAny>(req: Request, schema: S): z.output<S> => schema.parse(req.query);

export const param = (req: Request, name: string): string => {
  const v = req.params[name];
  if (typeof v !== 'string' || v.length === 0 || v.length > 128) throw new Error(`Invalid param ${name}`);
  return v;
};
