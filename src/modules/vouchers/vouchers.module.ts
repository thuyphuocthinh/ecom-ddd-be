import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { CartModule } from '../cart/cart.module.js';
import { vouchersConfig } from './vouchers.config.js';
import {
  CheckVoucherHandler,
  ListVouchersHandler,
  PreviewVoucherHandler,
  RedeemVoucherHandler,
  RepairLeakedVoucherTakesHandler,
  ReturnVoucherUseHandler,
  UndoVoucherTakeHandler,
  VoucherChecker,
  VoucherMaintenance,
  VoucherUsageReader,
  VoucherUsageRebuilder,
} from './application/index.js';
import {
  PrismaVoucherRepository,
  RedisVoucherUsageStore,
} from './infrastructure/index.js';
import { VoucherController } from './presentation/index.js';

const CommandHandlers = [
  RedeemVoucherHandler,
  UndoVoucherTakeHandler,
  ReturnVoucherUseHandler,
  RepairLeakedVoucherTakesHandler,
];
const QueryHandlers = [
  CheckVoucherHandler,
  PreviewVoucherHandler,
  ListVouchersHandler,
];

/**
 * Vouchers: discount codes with a limited number of uses. The order module takes and gives back
 * uses through the command bus; customers list and preview codes through the controller. No
 * endpoint changes a voucher: they are created and edited with SQL. PrismaService, RedisService
 * and LockService come from the global modules in AppModule.
 */
@Module({
  imports: [
    CqrsModule,
    ConfigModule.forFeature(vouchersConfig),
    CartModule, // GetCartQuery, through the query bus
  ],
  controllers: [VoucherController],
  providers: [
    { provide: 'IVoucherRepository', useClass: PrismaVoucherRepository },
    { provide: 'IVoucherUsageStore', useClass: RedisVoucherUsageStore },
    VoucherChecker,
    VoucherUsageReader,
    VoucherUsageRebuilder,
    VoucherMaintenance,
    ...CommandHandlers,
    ...QueryHandlers,
  ],
})
export class VouchersModule {}
