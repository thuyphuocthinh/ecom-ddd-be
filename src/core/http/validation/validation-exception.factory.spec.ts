import { describe, it, expect } from 'vitest';
import {
  formatValidationErrors,
  createValidationExceptionFactory,
} from './validation-exception.factory.js';
import type { ValidationError } from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import { CoreErrorCodes } from '../../domain/exceptions/error-codes.js';

describe('ValidationExceptionFactory', () => {
  it('formats flat validation errors correctly', () => {
    const errors: ValidationError[] = [
      {
        property: 'email',
        constraints: {
          isEmail: 'email must be an email',
          isNotEmpty: 'email should not be empty',
        },
      },
      {
        property: 'age',
        constraints: {
          min: 'age must not be less than 18',
        },
      },
    ];

    const result = formatValidationErrors(errors);

    expect(result).toEqual([
      { name: 'email', reason: 'email must be an email', code: 'ISEMAIL' },
      {
        name: 'email',
        reason: 'email should not be empty',
        code: 'ISNOTEMPTY',
      },
      { name: 'age', reason: 'age must not be less than 18', code: 'MIN' },
    ]);
  });

  it('formats nested objects and arrays with correct paths', () => {
    const errors: ValidationError[] = [
      {
        property: 'items',
        children: [
          {
            property: '0',
            children: [
              {
                property: 'quantity',
                constraints: {
                  min: 'quantity must be greater than 0',
                },
              },
            ],
          },
        ],
      },
      {
        property: 'shippingAddress',
        children: [
          {
            property: 'phone',
            constraints: {
              isNotEmpty: 'phone should not be empty',
            },
          },
        ],
      },
    ];

    const result = formatValidationErrors(errors);

    expect(result).toEqual([
      {
        name: 'items[0].quantity',
        reason: 'quantity must be greater than 0',
        code: 'MIN',
      },
      {
        name: 'shippingAddress.phone',
        reason: 'phone should not be empty',
        code: 'ISNOTEMPTY',
      },
    ]);
  });

  it('createValidationExceptionFactory produces a structured BadRequestException', () => {
    const factory = createValidationExceptionFactory();
    const errors: ValidationError[] = [
      {
        property: 'name',
        constraints: { isNotEmpty: 'name is required' },
      },
    ];

    const exception = factory(errors);

    expect(exception).toBeInstanceOf(BadRequestException);
    const res = exception.getResponse() as Record<string, unknown>;
    expect(res).toMatchObject({
      statusCode: 400,
      code: CoreErrorCodes.VALIDATION_ERROR.code,
      message: CoreErrorCodes.VALIDATION_ERROR.message,
      invalid_params: [
        { name: 'name', reason: 'name is required', code: 'ISNOTEMPTY' },
      ],
    });
  });
});
