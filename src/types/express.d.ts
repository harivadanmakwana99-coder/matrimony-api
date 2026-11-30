import type { User } from '@/modules/users/user.types';

declare global {
  namespace Express {
    interface Request {
      /** Set by `authenticate`. Fresh from the DB on every request. */
      user?: User;
    }
  }
}

export {};
