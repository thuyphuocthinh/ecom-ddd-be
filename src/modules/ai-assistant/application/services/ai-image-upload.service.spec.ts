import { describe, expect, it, vi } from 'vitest';
import type { IImageStorage, ValidatedImageFile } from '@/core/index.js';
import {
  AI_CHAT_IMAGE_FIT,
  AiImageUploadService,
} from './ai-image-upload.service.js';

describe('AiImageUploadService', () => {
  it('uploads validated image to scoped ai-chat path and returns secure url metadata', async () => {
    const uploadMock = vi
      .fn()
      .mockResolvedValue('https://res.cloudinary.com/demo/ai-chat/img.webp');
    const storage = {
      upload: uploadMock,
      delete: vi.fn(),
    } as unknown as IImageStorage;

    const service = new AiImageUploadService(storage);
    const validated: ValidatedImageFile = {
      buffer: Buffer.from([1, 2, 3]),
      type: 'webp',
      mime: 'image/webp',
      sizeBytes: 1024,
      sizeKb: 1,
      sizeMb: 0,
      dimensions: { width: 800, height: 600 },
    };

    const result = await service.uploadChatImage('customer-u1', validated);

    expect(uploadMock).toHaveBeenCalledWith({
      path: expect.stringMatching(/^ai-chat\/customer-u1\/.+$/),
      image: validated.buffer,
      type: 'webp',
      fit: AI_CHAT_IMAGE_FIT,
    });
    expect(result).toEqual({
      url: 'https://res.cloudinary.com/demo/ai-chat/img.webp',
      mimeType: 'image/webp',
      sizeBytes: 1024,
    });
  });
});
