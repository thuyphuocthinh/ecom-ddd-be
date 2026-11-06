import { BadRequestException, HttpStatus } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import type { InvalidParam } from '../types/problem-details.js';
import { CoreErrorCodes } from '../../domain/exceptions/error-codes.js';

/**
 * Đệ quy duyệt cây lỗi `ValidationError` từ class-validator để tạo danh sách `InvalidParam` phẳng.
 * Tự động format path đẹp cho mảng và object lồng nhau: "shippingAddress.phone", "items[0].quantity".
 */
export function formatValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): InvalidParam[] {
  const result: InvalidParam[] = [];

  for (const error of errors) {
    const isArrayIndex = /^\d+$/.test(error.property);
    const currentPath = parentPath
      ? isArrayIndex
        ? `${parentPath}[${error.property}]`
        : `${parentPath}.${error.property}`
      : error.property;

    if (error.constraints) {
      for (const [constraintKey, reason] of Object.entries(error.constraints)) {
        result.push({
          name: currentPath,
          reason,
          code: constraintKey.toUpperCase(),
        });
      }
    }

    if (error.children && error.children.length > 0) {
      result.push(...formatValidationErrors(error.children, currentPath));
    }
  }

  return result;
}

/**
 * Factory tạo `BadRequestException` mang cấu trúc chuẩn bị sẵn cho AllExceptionsFilter (RFC 9457)
 */
export function createValidationExceptionFactory() {
  return (errors: ValidationError[]): BadRequestException => {
    const invalidParams = formatValidationErrors(errors);

    return new BadRequestException({
      statusCode: HttpStatus.BAD_REQUEST,
      code: CoreErrorCodes.VALIDATION_ERROR.code,
      message: CoreErrorCodes.VALIDATION_ERROR.message,
      invalid_params: invalidParams,
    });
  };
}
