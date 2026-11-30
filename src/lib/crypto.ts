import { createHash, randomBytes, randomUUID } from 'node:crypto';

/** URL-safe random token (default 48 bytes ⇒ 64 chars). */
export function randomToken(bytes = 48): string {
  return randomBytes(bytes).toString('base64url');
}

/** Tokens are stored only as SHA-256 hashes so a DB leak can't be replayed. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export const newId = (): string => randomUUID();
