import { Router, type RequestHandler } from 'express';
import { currentUser } from '@/middleware/authenticate';
import { toCurrentUserDto } from './user.types';

export function usersRoutes(authenticate: RequestHandler): Router {
  const r = Router();

  /** Own account only — there is intentionally no GET /users/:id for members. */
  r.get('/me', authenticate, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ data: { user: toCurrentUserDto(currentUser(req)) } });
  });

  return r;
}
