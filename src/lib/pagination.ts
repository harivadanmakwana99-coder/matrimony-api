import type { PaginationMeta } from '@/shared';
import type { Page, PageRequest } from '@/modules/users/user.types';

export const toPageRequest = (q: { page: number; pageSize: number }): PageRequest => ({
  offset: (q.page - 1) * q.pageSize,
  limit: q.pageSize,
});

export interface Paged<T> {
  data: T[];
  meta: PaginationMeta;
}

export const toPaged = <T>(page: Page<T>, q: { page: number; pageSize: number }): Paged<T> => ({
  data: page.items,
  meta: { page: q.page, pageSize: q.pageSize, total: page.total },
});

/** In-memory helper used by fallback/in-memory implementations. */
export const slicePage = <T>(all: T[], p: PageRequest): Page<T> => ({
  items: all.slice(p.offset, p.offset + p.limit),
  total: all.length,
});
