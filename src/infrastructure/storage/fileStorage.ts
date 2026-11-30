import type { FirebaseServices } from '@/infrastructure/firebase/firebaseAdmin';

export interface SignedUrlOptions {
  expiresInSeconds: number;
  disposition: 'inline' | 'attachment';
  downloadFileName?: string;
}

/**
 * Private object storage. Objects are referenced by `path` only — public URLs are
 * never stored or returned. Read access is only via short-lived signed URLs that
 * services issue AFTER an authorization check.
 */
export interface FileStorage {
  upload(path: string, data: Buffer, contentType: string, metadata?: Record<string, string>): Promise<void>;
  delete(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  getSignedReadUrl(path: string, opts: SignedUrlOptions): Promise<{ url: string; expiresAt: Date }>;
}

const MAX_SIGNED_URL_SECONDS = 15 * 60;

export class FirebaseFileStorage implements FileStorage {
  constructor(private readonly bucket: FirebaseServices['bucket']) {}

  async upload(path: string, data: Buffer, contentType: string, metadata: Record<string, string> = {}) {
    await this.bucket.file(path).save(data, {
      resumable: false,
      contentType,
      metadata: { cacheControl: 'private, max-age=0, no-store', metadata },
    });
  }

  async delete(path: string) {
    await this.bucket.file(path).delete({ ignoreNotFound: true });
  }

  async exists(path: string) {
    const [exists] = await this.bucket.file(path).exists();
    return exists;
  }

  async getSignedReadUrl(path: string, opts: SignedUrlOptions) {
    const seconds = Math.min(opts.expiresInSeconds, MAX_SIGNED_URL_SECONDS);
    const expiresAt = new Date(Date.now() + seconds * 1000);
    const fileName = (opts.downloadFileName ?? 'file').replace(/[^\w.-]/g, '_');
    const [url] = await this.bucket.file(path).getSignedUrl({
      version: 'v4',
      action: 'read',
      expires: expiresAt,
      responseDisposition: `${opts.disposition}; filename="${fileName}"`,
    });
    return { url, expiresAt };
  }
}
