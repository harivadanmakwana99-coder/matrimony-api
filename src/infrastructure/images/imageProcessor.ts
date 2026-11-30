import sharp from 'sharp';

export interface ProcessedImage {
  data: Buffer;
  contentType: 'image/webp';
  width: number;
  height: number;
}

/**
 * Re-encodes every uploaded photo: strips ALL metadata (EXIF incl. GPS location),
 * normalizes orientation, caps dimensions and neutralizes polyglot/malformed files.
 */
export interface ImageProcessor {
  normalize(input: Buffer): Promise<ProcessedImage>;
}

export class SharpImageProcessor implements ImageProcessor {
  async normalize(input: Buffer): Promise<ProcessedImage> {
    const { data, info } = await sharp(input, { failOn: 'error', limitInputPixels: 40_000_000 })
      .rotate() // apply EXIF orientation before metadata is dropped
      .resize({ width: 1200, height: 1500, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { data, contentType: 'image/webp', width: info.width, height: info.height };
  }
}
