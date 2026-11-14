import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  IMAGE_STORAGE,
  validateAndProcessImage,
  type IImageStorage,
} from '@/core/index.js';
import {
  UploadProductImageCommand,
  type UploadImageResult,
} from './upload-product-image.command.js';

export const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const PRODUCT_IMAGE_FIT = {
  width: 1600,
  height: 1600,
  crop: 'limit' as const,
};

@CommandHandler(UploadProductImageCommand)
export class UploadProductImageHandler implements ICommandHandler<
  UploadProductImageCommand,
  UploadImageResult
> {
  private readonly logger = new Logger(UploadProductImageHandler.name);

  constructor(
    @Inject(IMAGE_STORAGE)
    private readonly storage: IImageStorage,
  ) {}

  async execute(
    command: UploadProductImageCommand,
  ): Promise<UploadImageResult> {
    const processed = validateAndProcessImage(command.image, {
      maxBytes: PRODUCT_IMAGE_MAX_BYTES,
    });

    const fileName = randomUUID();
    const storagePath = `products/${fileName}`;

    this.logger.log(
      `Tải ảnh lên Cloudinary: ${storagePath} (${processed.sizeMb} MB, ${processed.mime}, ${
        processed.dimensions
          ? `${processed.dimensions.width}x${processed.dimensions.height}px`
          : 'N/A'
      })`,
    );

    const secureUrl = await this.storage.upload({
      path: storagePath,
      image: command.image!,
      type: processed.type,
      fit: PRODUCT_IMAGE_FIT,
    });

    return {
      url: secureUrl,
      publicId: storagePath,
      format: processed.type,
      size: processed.sizeBytes,
    };
  }
}
