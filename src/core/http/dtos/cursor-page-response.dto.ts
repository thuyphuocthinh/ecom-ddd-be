import { ApiProperty } from '@nestjs/swagger';
import { CursorPage } from '../../domain/types/cursor-page.js';

/** The `meta` of a cursor page: is there a next page, and the cursor to read it with. */
export class CursorPageMetaDto {
  @ApiProperty()
  hasMore: boolean;

  @ApiProperty({ nullable: true, type: String })
  nextCursor: string | null;
}

export class CursorPageResponseDto<T> {
  // @ApiProperty for data is usually defined dynamically per controller using @ApiExtraModels
  // or a custom decorator. We'll leave the basic structure here.
  data: T[];

  @ApiProperty()
  meta: CursorPageMetaDto;

  static map<T, U>(
    result: CursorPage<T>,
    mapperFn: (item: T) => U,
  ): CursorPageResponseDto<U> {
    const response = new CursorPageResponseDto<U>();
    response.data = result.data.map(mapperFn);
    response.meta = result.meta;
    return response;
  }
}
