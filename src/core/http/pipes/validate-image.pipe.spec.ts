import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ValidateImagePipe } from './validate-image.pipe.js';

const VALID_PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x80,
]);

describe('ValidateImagePipe', () => {
  it('returns ValidatedImageFile with detected type, mime, sizeBytes, and dimensions for valid PNG', () => {
    const pipe = new ValidateImagePipe({ maxBytes: 1024 * 1024 });

    const result = pipe.transform({
      buffer: VALID_PNG_HEADER,
      originalname: 'shirt.png',
    });

    expect(result).toMatchObject({
      buffer: VALID_PNG_HEADER,
      originalname: 'shirt.png',
      type: 'png',
      mime: 'image/png',
      sizeBytes: VALID_PNG_HEADER.length,
      dimensions: { width: 256, height: 128 },
    });
  });

  it('rejects missing file, spoofed non-image bytes, and oversized payload with BadRequestException', () => {
    const pipe = new ValidateImagePipe({ maxBytes: 16 });

    expect(() => pipe.transform(undefined)).toThrow(BadRequestException);
    expect(() =>
      pipe.transform({
        buffer: Buffer.from('<svg></svg>'),
        originalname: 'xss.png',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      pipe.transform({
        buffer: VALID_PNG_HEADER,
        originalname: 'too-big.png',
      }),
    ).toThrow(BadRequestException);
  });
});
