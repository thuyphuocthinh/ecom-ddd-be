import { ApiProperty } from '@nestjs/swagger';

/** The `meta` of a numbered page ("page 3 of 12"), as `toNumberedPageWithTotalPages` builds it. */
export class NumberedPageMetaDto {
  @ApiProperty({ minimum: 1 })
  page: number;

  @ApiProperty()
  limit: number;

  @ApiProperty()
  hasMore: boolean;

  @ApiProperty({ description: 'How many rows match, counted up to a ceiling' })
  total: number;

  @ApiProperty({ description: 'True when more rows than `total` match' })
  totalCapped: boolean;

  @ApiProperty({ required: false })
  totalPages?: number;
}
