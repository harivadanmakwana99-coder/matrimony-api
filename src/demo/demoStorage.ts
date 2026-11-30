import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import type { FileStorage, SignedUrlOptions } from '@/infrastructure/storage/fileStorage';

/**
 * Demo-only private storage that behaves like Firebase Storage signed URLs:
 * files live in memory and are only reachable through short-lived HMAC-signed
 * URLs issued by the API after its normal authorization checks.
 */
export class DemoFileStorage implements FileStorage {
  private readonly files = new Map<string, { data: Buffer; contentType: string }>();
  private readonly key = randomBytes(32);

  constructor(private readonly publicPrefix = '/api/v1/demo-files') {}

  async upload(path: string, data: Buffer, contentType: string) {
    this.files.set(path, { data, contentType });
  }
  async delete(path: string) {
    this.files.delete(path);
  }
  async exists(path: string) {
    return this.files.has(path);
  }
  async getSignedReadUrl(path: string, opts: SignedUrlOptions) {
    const expiresAt = new Date(Date.now() + opts.expiresInSeconds * 1000);
    const exp = String(expiresAt.getTime());
    const name = (opts.downloadFileName ?? 'file').replace(/[^\w.-]/g, '_');
    const sig = this.sign(path, exp, opts.disposition, name);
    const qs = new URLSearchParams({ exp, d: opts.disposition, n: name, sig });
    return { url: `${this.publicPrefix}/${path}?${qs}`, expiresAt };
  }

  private sign(...parts: string[]) {
    return createHmac('sha256', this.key).update(parts.join('|')).digest('base64url');
  }

  /** Express handler for GET {publicPrefix}/*filePath */
  serve = (req: Request, res: Response) => {
    const segments = (req.params as { filePath?: string[] }).filePath ?? [];
    const path = segments.join('/');
    const { exp = '', d = 'inline', n = 'file', sig = '' } = req.query as Record<string, string>;
    const expected = Buffer.from(this.sign(path, exp, d, n));
    const given = Buffer.from(sig);
    const valid = given.length === expected.length && timingSafeEqual(given, expected) && Number(exp) > Date.now();
    const file = this.files.get(path);
    if (!valid || !file) {
      res.status(403).type('text/plain').send('Link expired or invalid');
      return;
    }
    res.set({
      'Content-Type': file.contentType,
      'Content-Disposition': `${d === 'attachment' ? 'attachment' : 'inline'}; filename="${n}"`,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(file.data);
  };
}
