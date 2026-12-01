import { Injectable, type PipeTransform } from '@nestjs/common';
import {
  validateAndProcessImage,
  type ImageValidationOptions,
  type ProcessedImage,
} from '../../utils/image.util.js';

export interface UploadedMulterFile {
  buffer: Buffer;
  originalname?: string;
  mimetype?: string;
  size?: number;
}

export interface ValidatedImageFile extends ProcessedImage {
  buffer: Buffer;
  originalname?: string;
}

/**
 * HTTP Pipe tiền kiểm duyệt ảnh tại boundary của Controller:
 * - Tái sử dụng `validateAndProcessImage()` (dung lượng, magic bytes JPEG/PNG/WebP, kích thước pixel).
 * - Trả về `ValidatedImageFile` đã xác thực để Application Service giữ trọn Single Responsibility.
 */
@Injectable()
export class ValidateImagePipe implements PipeTransform<
  UploadedMulterFile | undefined,
  ValidatedImageFile
> {
  constructor(private readonly options: ImageValidationOptions = {}) {}

  transform(file: UploadedMulterFile | undefined): ValidatedImageFile {
    const processed = validateAndProcessImage(file?.buffer, this.options);
    return {
      ...processed,
      buffer: file!.buffer,
      originalname: file?.originalname,
    };
  }
}
