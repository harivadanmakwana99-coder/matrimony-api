import { z } from 'zod';
import { LIMITS } from '../constants/limits';

/** Optional free text. '' and null are both accepted and normalized to null by the API. */
export const optionalText = (max: number) =>
  z.string().trim().max(max, 'validation.tooLong').nullish();

export const requiredText = (max: number) =>
  z.string({ required_error: 'validation.required' }).trim().min(1, 'validation.required').max(max, 'validation.tooLong');

export const enumOf = <T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values, { errorMap: () => ({ message: 'validation.required' }) });

/** Page params from a query string. */
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(LIMITS.pageSize.max).default(LIMITS.pageSize.default),
});
export type PaginationInput = z.input<typeof paginationSchema>;

export const idParamSchema = z.object({ id: z.string().min(1).max(128) });
export const userIdParamSchema = z.object({ userId: z.string().min(1).max(128) });
