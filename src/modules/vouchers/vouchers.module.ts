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
import {
  VoucherController,
  AdminVoucherController,
} from './presentation/index.js';
import { AdminVoucherService } from './application/services/admin-voucher.service.js';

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

@Module({
  imports: [
    CqrsModule,
    ConfigModule.forFeature(vouchersConfig),
    CartModule, // GetCartQuery, through the query bus
  ],
  controllers: [VoucherController, AdminVoucherController],
  providers: [
    { provide: 'IVoucherRepository', useClass: PrismaVoucherRepository },
    { provide: 'IVoucherUsageStore', useClass: RedisVoucherUsageStore },
    VoucherChecker,
    VoucherUsageReader,
    VoucherUsageRebuilder,
    VoucherMaintenance,
    AdminVoucherService,
    ...CommandHandlers,
    ...QueryHandlers,
  ],
  exports: [AdminVoucherService],
})
export class VouchersModule {}
