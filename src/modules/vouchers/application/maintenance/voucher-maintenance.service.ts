import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { CoreErrorCodes, DomainException, LockService } from '@/core/index.js';
import { vouchersConfig, type VouchersConfig } from '../../vouchers.config.js';
import { RepairLeakedVoucherTakesCommand } from '../commands/repair-leaked-voucher-takes.command.js';

const LOCK_NAME = 'voucher:maintenance';
const LOCK_TTL_MS = 5 * 60_000;

/**
 * Runs the safety net on a timer: give back the uses taken for orders that were never saved. Every
 * copy of the server runs this, but under a lock that is not waited for: the one that gets it
 * works, the others skip that round. The job is safe to repeat anyway.
 *
 * (Giving back the use of a cancelled or expired order is the sweep of the order module, because
 * the flag that says "still to give back" is on the order.)
 *
 * `0` seconds switches it off, which is what tests do and then call `runOnce` themselves.
 */
@Injectable()
export class VoucherMaintenance
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(VoucherMaintenance.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly commandBus: CommandBus,
    private readonly locks: LockService,
    @Inject(vouchersConfig.KEY) private readonly config: VouchersConfig,
  ) {}

  onApplicationBootstrap(): void {
    const seconds = this.config.maintenanceIntervalSeconds;
    if (seconds <= 0) return;
    this.timer = setInterval(() => void this.runOnce(), seconds * 1000);
    // Never keep the process alive just for this timer
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One round. Never throws: a failed round is logged and the next one tries again. */
  async runOnce(): Promise<void> {
    try {
      await this.locks.run(
        LOCK_NAME,
        async () => {
          await this.commandBus.execute(new RepairLeakedVoucherTakesCommand());
        },
        { ttlMs: LOCK_TTL_MS, waitMs: 0 },
      );
    } catch (error) {
      if (
        error instanceof DomainException &&
        error.code === CoreErrorCodes.RESOURCE_BUSY.code
      ) {
        return; // another copy is doing this round
      }
      this.logger.error(
        `Voucher maintenance failed: ${(error as Error).message}`,
      );
    }
  }
}
