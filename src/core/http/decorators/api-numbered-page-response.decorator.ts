import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { NumberedPageMetaDto } from '../dtos/numbered-page-response.dto.js';

/**
 * Documents a 200 answer shaped like `{ data: Item[], meta: NumberedPageMeta }`, the shape of a
 * numbered page. `@ApiResponse({ type: [Item] })` would claim the answer is a bare array.
 */
export const ApiNumberedPageResponse = (
  item: Type<unknown>,
  description?: string,
) =>
  applyDecorators(
    ApiExtraModels(NumberedPageMetaDto, item),
    ApiResponse({
      status: 200,
      description,
      schema: {
        type: 'object',
        required: ['data', 'meta'],
        properties: {
          data: { type: 'array', items: { $ref: getSchemaPath(item) } },
          meta: { $ref: getSchemaPath(NumberedPageMetaDto) },
        },
      },
    }),
  );
