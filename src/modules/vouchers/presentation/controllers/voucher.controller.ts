import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  JwtAuthGuard,
  CurrentUser,
  RateLimit,
  buildTTL,
} from '@/core/index.js';
import type { ICurrentUser } from '@/core/index.js';
import {
  ListVouchersQuery,
  PreviewVoucherQuery,
} from '../../application/index.js';
import type {
  VoucherListItem,
  VoucherPreview,
} from '../../application/index.js';
import {
  PreviewVoucherDto,
  VoucherListItemResponseDto,
  VoucherPreviewResponseDto,
} from '../dtos/voucher.dto.js';

// Each route is counted on its own, per user per minute. Trying codes at random is slowed down by
// the tighter limit on the route that takes a code.
const LIST_LIMIT = {
  limit: 60,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;
const PREVIEW_LIMIT = {
  limit: 10,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

/** The vouchers a signed-in user can pick from and try on their cart. Nothing here takes a use. */
@ApiTags('Vouchers')
@Controller('vouchers')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class VoucherController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  @RateLimit(LIST_LIMIT)
  @ApiOperation({
    summary:
      'The vouchers running now, each marked usable or not for my cart (and why not)',
  })
  @ApiResponse({ status: 200, type: [VoucherListItemResponseDto] })
  @ApiResponse({ status: 503, description: 'Vouchers unavailable (VOU-007)' })
  async list(@CurrentUser() user: ICurrentUser): Promise<VoucherListItem[]> {
    return this.queryBus.execute(new ListVouchersQuery(user.id));
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @RateLimit(PREVIEW_LIMIT)
  @ApiOperation({
    summary:
      'How much a voucher would take off my cart right now (takes no use of the voucher)',
  })
  @ApiResponse({ status: 200, type: VoucherPreviewResponseDto })
  @ApiResponse({ status: 404, description: 'No such voucher (VOU-001)' })
  @ApiResponse({
    status: 409,
    description:
      'Cannot be used now (VOU-002), does not fit the cart (VOU-003), used up (VOU-004), used up by me (VOU-005), or the cart is empty (ORD-003)',
  })
  async preview(
    @CurrentUser() user: ICurrentUser,
    @Body() dto: PreviewVoucherDto,
  ): Promise<VoucherPreview> {
    return this.queryBus.execute(new PreviewVoucherQuery(user.id, dto.code));
  }
}
