import { UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  ImageUploadController,
  SHARED_IMAGE_FIT,
} from './image-upload.controller.js';

describe('ImageUploadController', () => {
  it('uploads validated image to requested folder and returns metadata', async () => {
    const imageStorage = {
      upload: vi
        .fn()
        .mockResolvedValue('https://cdn.example.com/support-tickets/u1/1.webp'),
      delete: vi.fn(),
    };
    const controller = new ImageUploadController(imageStorage);
    const buffer = Buffer.from('fake-webp-bytes');

    const result = await controller.uploadImage(
      { id: 'usr_1', role: UserRole.CUSTOMER, ver: 1, sid: 'sid_1' },
      { folder: 'support-tickets' },
      {
        buffer,
        type: 'webp',
        mime: 'image/webp',
        sizeBytes: buffer.length,
        sizeKb: 1,
        sizeMb: 0.001,
        dimensions: { width: 800, height: 600 },
      },
    );

    expect(imageStorage.upload).toHaveBeenCalledWith({
      path: expect.stringMatching(/^support-tickets\/usr_1\/.+$/),
      image: buffer,
      type: 'webp',
      fit: SHARED_IMAGE_FIT,
    });
    expect(result).toEqual({
      url: 'https://cdn.example.com/support-tickets/u1/1.webp',
      mimeType: 'image/webp',
      sizeBytes: buffer.length,
    });
  });

  it('defaults folder to ai-chat when omitted', async () => {
    const imageStorage = {
      upload: vi
        .fn()
        .mockResolvedValue('https://cdn.example.com/ai-chat/1.png'),
      delete: vi.fn(),
    };
    const controller = new ImageUploadController(imageStorage);

    await controller.uploadImage(
      { id: 'usr_2', role: UserRole.CUSTOMER, ver: 1, sid: 'sid_2' },
      {},
      {
        buffer: Buffer.from('png'),
        type: 'png',
        mime: 'image/png',
        sizeBytes: 3,
        sizeKb: 1,
        sizeMb: 0.001,
        dimensions: { width: 100, height: 100 },
      },
    );

    expect(imageStorage.upload).toHaveBeenCalledWith(
      expect.objectContaining({
        path: expect.stringMatching(/^ai-chat\/usr_2\/.+$/),
      }),
    );
  });
});
