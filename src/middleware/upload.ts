import multer from 'multer';
import { LIMITS } from '@/shared';

/**
 * Single-file, in-memory uploads with hard size limits. Content type is NOT
 * trusted here — services sniff magic bytes and re-encode images.
 */
const single = (maxBytes: number) =>
  multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1, fields: 5 } }).single('file');

export const uploadPhoto = single(LIMITS.photos.maxBytes);
export const uploadBiodata = single(LIMITS.biodata.maxBytes);
