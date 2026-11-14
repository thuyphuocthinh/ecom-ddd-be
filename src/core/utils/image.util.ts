import { BadRequestException } from '@nestjs/common';
import type { ImageType } from '../infrastructure/storage/image-storage.port.js';
import { detectImageType } from '../infrastructure/storage/image-type.js';

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface ProcessedImage {
  type: ImageType;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  sizeKb: number;
  sizeMb: number;
  dimensions: ImageDimensions | null;
}

export interface ImageValidationOptions {
  maxBytes?: number; // Mặc định 5MB
  allowedTypes?: ImageType[]; // Mặc định ['jpeg', 'png', 'webp']
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
}

const MIME_MAP: Record<ImageType, 'image/jpeg' | 'image/png' | 'image/webp'> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * Trích xuất kích thước width x height (px) trực tiếp từ binary header của JPEG, PNG hoặc WebP.
 * Chạy cực nhanh trong bộ nhớ, không cần spawn process hay thư viện native.
 */
export function extractImageDimensions(
  buffer: Buffer,
  type: ImageType,
): ImageDimensions | null {
  try {
    if (type === 'png' && buffer.length >= 24) {
      // PNG IHDR: Width tại offset 16 (4 bytes BE), Height tại offset 20 (4 bytes BE)
      return {
        width: buffer.readUInt32BE(16),
        height: buffer.readUInt32BE(20),
      };
    }

    if (type === 'jpeg' && buffer.length >= 4) {
      // Quét các marker SOF (Start of Frame)
      let offset = 2;
      while (offset < buffer.length) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        // Các SOF markers chứa dimensions: 0xC0..0xC3, 0xC5..0xC7, 0xC9..0xCB, 0xCD..0xCF
        const isSof =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf);

        if (isSof && offset + 8 < buffer.length) {
          return {
            height: buffer.readUInt16BE(offset + 5),
            width: buffer.readUInt16BE(offset + 7),
          };
        }

        const segmentLength = buffer.readUInt16BE(offset + 2);
        offset += 2 + segmentLength;
      }
    }

    if (type === 'webp' && buffer.length >= 30) {
      const format = buffer.toString('latin1', 12, 16);
      if (format === 'VP8 ' && buffer.length >= 30) {
        // WebP lossy
        return {
          width: buffer.readUInt16LE(26) & 0x3fff,
          height: buffer.readUInt16LE(28) & 0x3fff,
        };
      }
      if (format === 'VP8L' && buffer.length >= 25) {
        // WebP lossless
        const b0 = buffer[21];
        const b1 = buffer[22];
        const b2 = buffer[23];
        const b3 = buffer[24];
        return {
          width: 1 + (((b1 & 0x3f) << 8) | b0),
          height: 1 + (((b3 & 0xf) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
        };
      }
      if (format === 'VP8X' && buffer.length >= 30) {
        // WebP extended
        return {
          width: 1 + buffer.readUIntLE(24, 3),
          height: 1 + buffer.readUIntLE(27, 3),
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Xử lý & tiền kiểm duyệt toàn diện ảnh:
 * - Kiểm tra dung lượng (Bytes, KB, MB)
 * - Xác định type qua Magic Bytes (JPEG, PNG, WebP)
 * - Tra cứu MIME type chuẩn
 * - Đo lường kích thước pixel (Width, Height)
 * - Kiểm tra ràng buộc kích cỡ nếu có (min/max dimensions)
 */
export function validateAndProcessImage(
  buffer?: Buffer,
  options: ImageValidationOptions = {},
): ProcessedImage {
  const {
    maxBytes = 5 * 1024 * 1024,
    allowedTypes = ['jpeg', 'png', 'webp'],
    minWidth,
    minHeight,
    maxWidth,
    maxHeight,
  } = options;

  if (!buffer || buffer.length === 0) {
    throw new BadRequestException('Vui lòng cung cấp file ảnh hợp lệ');
  }

  const sizeBytes = buffer.length;
  const sizeKb = Number((sizeBytes / 1024).toFixed(2));
  const sizeMb = Number((sizeBytes / (1024 * 1024)).toFixed(2));

  if (sizeBytes > maxBytes) {
    const maxMb = Number((maxBytes / (1024 * 1024)).toFixed(1));
    throw new BadRequestException(
      `Dung lượng ảnh (${sizeMb} MB) vượt quá giới hạn cho phép (tối đa ${maxMb} MB)`,
    );
  }

  const type = detectImageType(buffer);
  if (!type || !allowedTypes.includes(type)) {
    throw new BadRequestException(
      `Định dạng ảnh không hợp lệ. Chỉ chấp nhận: ${allowedTypes.join(', ').toUpperCase()}`,
    );
  }

  const dimensions = extractImageDimensions(buffer, type);

  if (dimensions) {
    if (minWidth && dimensions.width < minWidth) {
      throw new BadRequestException(
        `Chiều rộng ảnh tối thiểu là ${minWidth}px (hiện tại: ${dimensions.width}px)`,
      );
    }
    if (minHeight && dimensions.height < minHeight) {
      throw new BadRequestException(
        `Chiều cao ảnh tối thiểu là ${minHeight}px (hiện tại: ${dimensions.height}px)`,
      );
    }
    if (maxWidth && dimensions.width > maxWidth) {
      throw new BadRequestException(
        `Chiều rộng ảnh tối đa là ${maxWidth}px (hiện tại: ${dimensions.width}px)`,
      );
    }
    if (maxHeight && dimensions.height > maxHeight) {
      throw new BadRequestException(
        `Chiều cao ảnh tối đa là ${maxHeight}px (hiện tại: ${dimensions.height}px)`,
      );
    }
  }

  return {
    type,
    mime: MIME_MAP[type],
    sizeBytes,
    sizeKb,
    sizeMb,
    dimensions,
  };
}
