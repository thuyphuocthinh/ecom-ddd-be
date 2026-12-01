import { Inject, Injectable } from '@nestjs/common';
import {
  IMAGE_STORAGE,
  snowflake,
  type IImageStorage,
  type ValidatedImageFile,
} from '@/core/index.js';

export const AI_CHAT_IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const AI_CHAT_IMAGE_REQUEST_MAX_BYTES =
  AI_CHAT_IMAGE_MAX_BYTES + 64 * 1024;
export const AI_CHAT_IMAGE_FIT = {
  width: 1280,
  height: 1280,
  crop: 'limit' as const,
};

export interface UploadedAiImageResult {
  url: string;
  mimeType: ValidatedImageFile['mime'];
  sizeBytes: number;
}

/**
 * Application service thuần SRP cho upload ảnh khung chat AI:
 * toàn bộ validate file/dung lượng/magic-bytes đã được chặn ở HTTP boundary (`MaxBodySizeGuard` + `FileInterceptor` + `ValidateImagePipe`).
 */
@Injectable()
export class AiImageUploadService {
  constructor(
    @Inject(IMAGE_STORAGE)
    private readonly imageStorage: IImageStorage,
  ) {}

  async uploadChatImage(
    ownerScope: string,
    image: ValidatedImageFile,
  ): Promise<UploadedAiImageResult> {
    const url = await this.imageStorage.upload({
      path: `ai-chat/${ownerScope}/${snowflake.nextId()}`,
      image: image.buffer,
      type: image.type,
      fit: AI_CHAT_IMAGE_FIT,
    });

    return {
      url,
      mimeType: image.mime,
      sizeBytes: image.sizeBytes,
    };
  }
}
