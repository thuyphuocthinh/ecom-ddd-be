import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type { IImageStorage } from '@/core/index.js';
import {
  UploadProductImageHandler,
  PRODUCT_IMAGE_FIT,
} from './upload-product-image.handler.js';
import { UploadProductImageCommand } from './upload-product-image.command.js';
import { UploadProductImagesHandler } from './upload-product-images.handler.js';
import { UploadProductImagesCommand } from './upload-product-images.command.js';
import { CommandBus } from '@nestjs/cqrs';

describe('UploadProductImageHandler', () => {
  let handler: UploadProductImageHandler;
  let mockStorage: IImageStorage;

  // Minimal valid 1x1 PNG fixture
  const createPngBuffer = (): Buffer => {
    const buf = Buffer.alloc(33);
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    sig.forEach((byte, i) => (buf[i] = byte));
    buf.writeUInt32BE(13, 8);
    buf.write('IHDR', 12, 'ascii');
    buf.writeUInt32BE(100, 16);
    buf.writeUInt32BE(100, 20);
    return buf;
  };

  beforeEach(() => {
    mockStorage = {
      upload: vi
        .fn()
        .mockResolvedValue(
          'https://res.cloudinary.com/demo/image/upload/v1/products/sample.png',
        ),
      delete: vi.fn().mockResolvedValue(undefined),
    };
    handler = new UploadProductImageHandler(mockStorage);
  });

  it('uploads valid image to Cloudinary and returns upload result', async () => {
    const png = createPngBuffer();
    const command = new UploadProductImageCommand(png, 'test.png');

    const result = await handler.execute(command);

    expect(result.url).toBe(
      'https://res.cloudinary.com/demo/image/upload/v1/products/sample.png',
    );
    expect(result.format).toBe('png');
    expect(result.size).toBe(png.length);
    expect(result.publicId).toMatch(/^products\//);
    expect(mockStorage.upload).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'png',
        fit: PRODUCT_IMAGE_FIT,
      }),
    );
  });

  it('throws BadRequestException when file buffer is empty or missing', async () => {
    await expect(
      handler.execute(new UploadProductImageCommand(undefined)),
    ).rejects.toThrow(BadRequestException);
    await expect(
      handler.execute(new UploadProductImageCommand(Buffer.alloc(0))),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws BadRequestException when file is not a supported image', async () => {
    const fakeBuffer = Buffer.from('plain text not an image');
    await expect(
      handler.execute(new UploadProductImageCommand(fakeBuffer)),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('UploadProductImagesHandler', () => {
  it('delegates multiple image uploads to commandBus', async () => {
    const mockCommandBus = {
      execute: vi.fn().mockImplementation((cmd: UploadProductImageCommand) =>
        Promise.resolve({
          url: 'https://res.cloudinary.com/demo/image.png',
          publicId: 'products/123',
          format: 'png',
          size: 100,
        }),
      ),
    } as unknown as CommandBus;

    const handler = new UploadProductImagesHandler(mockCommandBus);
    const command = new UploadProductImagesCommand([
      Buffer.alloc(10),
      Buffer.alloc(20),
    ]);

    const result = await handler.execute(command);

    expect(result.items).toHaveLength(2);
    expect(mockCommandBus.execute).toHaveBeenCalledTimes(2);
  });

  it('rejects when images array is empty or exceeds limit', async () => {
    const mockCommandBus = { execute: vi.fn() } as unknown as CommandBus;
    const handler = new UploadProductImagesHandler(mockCommandBus);

    await expect(
      handler.execute(new UploadProductImagesCommand([])),
    ).rejects.toThrow(BadRequestException);

    const elevenImages = Array.from({ length: 11 }, () => Buffer.alloc(10));
    await expect(
      handler.execute(new UploadProductImagesCommand(elevenImages)),
    ).rejects.toThrow(BadRequestException);
  });
});
