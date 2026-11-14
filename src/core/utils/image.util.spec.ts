import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  extractImageDimensions,
  validateAndProcessImage,
} from './image.util.js';

describe('image.util', () => {
  // 1x1 PNG fixture with valid IHDR
  const createPngBuffer = (width = 100, height = 200): Buffer => {
    const buf = Buffer.alloc(33);
    // Signature
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    sig.forEach((byte, i) => (buf[i] = byte));
    // IHDR length: 13
    buf.writeUInt32BE(13, 8);
    // Chunk type: IHDR
    buf.write('IHDR', 12, 'ascii');
    // Width and Height
    buf.writeUInt32BE(width, 16);
    buf.writeUInt32BE(height, 20);
    return buf;
  };

  // Minimal JPEG fixture with SOF0 marker
  const createJpegBuffer = (width = 300, height = 400): Buffer => {
    const buf = Buffer.alloc(20);
    buf[0] = 0xff;
    buf[1] = 0xd8; // SOI
    buf[2] = 0xff;
    buf[3] = 0xc0; // SOF0
    buf.writeUInt16BE(15, 4); // segment length
    buf[6] = 8; // precision
    buf.writeUInt16BE(height, 7); // height
    buf.writeUInt16BE(width, 9); // width
    return buf;
  };

  // Minimal WebP lossy fixture
  const createWebpBuffer = (width = 50, height = 60): Buffer => {
    const buf = Buffer.alloc(32);
    buf.write('RIFF', 0, 'ascii');
    buf.writeUInt32LE(24, 4);
    buf.write('WEBP', 8, 'ascii');
    buf.write('VP8 ', 12, 'ascii');
    buf.writeUInt32LE(16, 16);
    // 3 bytes uncompressed header at 20..22
    buf[23] = 0x9d;
    buf[24] = 0x01;
    buf[25] = 0x2a; // VP8 start code
    buf.writeUInt16LE(width, 26);
    buf.writeUInt16LE(height, 28);
    return buf;
  };

  describe('extractImageDimensions', () => {
    it('correctly extracts PNG dimensions', () => {
      const png = createPngBuffer(800, 600);
      const dims = extractImageDimensions(png, 'png');
      expect(dims).toEqual({ width: 800, height: 600 });
    });

    it('correctly extracts JPEG dimensions', () => {
      const jpeg = createJpegBuffer(1920, 1080);
      const dims = extractImageDimensions(jpeg, 'jpeg');
      expect(dims).toEqual({ width: 1920, height: 1080 });
    });

    it('correctly extracts WebP dimensions', () => {
      const webp = createWebpBuffer(400, 300);
      const dims = extractImageDimensions(webp, 'webp');
      expect(dims).toEqual({ width: 400, height: 300 });
    });
  });

  describe('validateAndProcessImage', () => {
    it('validates a valid PNG file and returns metadata', () => {
      const png = createPngBuffer(500, 500);
      const result = validateAndProcessImage(png);

      expect(result.type).toBe('png');
      expect(result.mime).toBe('image/png');
      expect(result.sizeBytes).toBe(png.length);
      expect(result.sizeMb).toBeGreaterThanOrEqual(0);
      expect(result.dimensions).toEqual({ width: 500, height: 500 });
    });

    it('throws BadRequestException when buffer is missing or empty', () => {
      expect(() => validateAndProcessImage(undefined)).toThrow(
        BadRequestException,
      );
      expect(() => validateAndProcessImage(Buffer.alloc(0))).toThrow(
        BadRequestException,
      );
    });

    it('throws BadRequestException when size exceeds maxBytes', () => {
      const png = createPngBuffer(100, 100);
      expect(() => validateAndProcessImage(png, { maxBytes: 10 })).toThrow(
        /vượt quá giới hạn/,
      );
    });

    it('throws BadRequestException for invalid magic bytes', () => {
      const textBuffer = Buffer.from('This is a text file not an image');
      expect(() => validateAndProcessImage(textBuffer)).toThrow(
        /Định dạng ảnh không hợp lệ/,
      );
    });

    it('validates dimension constraints correctly', () => {
      const png = createPngBuffer(100, 100);
      expect(() => validateAndProcessImage(png, { minWidth: 200 })).toThrow(
        /Chiều rộng ảnh tối thiểu/,
      );
      expect(() => validateAndProcessImage(png, { maxHeight: 50 })).toThrow(
        /Chiều cao ảnh tối đa/,
      );
    });
  });
});
