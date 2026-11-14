import { CommandHandler, ICommandHandler, CommandBus } from '@nestjs/cqrs';
import { BadRequestException } from '@nestjs/common';
import {
  UploadProductImagesCommand,
  type UploadMultipleImagesResult,
} from './upload-product-images.command.js';
import {
  UploadProductImageCommand,
  type UploadImageResult,
} from './upload-product-image.command.js';

@CommandHandler(UploadProductImagesCommand)
export class UploadProductImagesHandler implements ICommandHandler<
  UploadProductImagesCommand,
  UploadMultipleImagesResult
> {
  constructor(private readonly commandBus: CommandBus) {}

  async execute(
    command: UploadProductImagesCommand,
  ): Promise<UploadMultipleImagesResult> {
    const { images } = command;

    if (!images || images.length === 0) {
      throw new BadRequestException('Vui lòng chọn ít nhất 1 file ảnh');
    }
    if (images.length > 10) {
      throw new BadRequestException('Mỗi lần chỉ được tải lên tối đa 10 ảnh');
    }

    const results = await Promise.all(
      images.map((buffer) =>
        this.commandBus.execute<UploadProductImageCommand, UploadImageResult>(
          new UploadProductImageCommand(buffer),
        ),
      ),
    );

    return { items: results };
  }
}
