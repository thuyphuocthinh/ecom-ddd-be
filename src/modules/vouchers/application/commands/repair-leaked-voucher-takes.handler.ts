import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import type {
  IVoucherRepository,
  IVoucherUsageStore,
} from '../../domain/index.js';
import { vouchersConfig, type VouchersConfig } from '../../vouchers.config.js';
import { RepairLeakedVoucherTakesCommand } from './repair-leaked-voucher-takes.command.js';

const BATCH_SIZE = 100;

/**
 * Repairs uses taken for orders that were never saved. Taking a use writes a "took a use" record
 * in Redis and puts the order on a watch list. A record still on the list after the grace period
 * means either the order was saved (then only the watching stops) or the process died before
 * saving it. Postgres decides which of the two:
 *
 *  - the order is in Postgres: it is a real use, leave it; just stop watching the record;
 *  - there is no such order: the use was taken for an order that does not exist, so give it back
 *    (this is the leak that would otherwise lose that use for good).
 */
@CommandHandler(RepairLeakedVoucherTakesCommand)
export class RepairLeakedVoucherTakesHandler implements ICommandHandler<RepairLeakedVoucherTakesCommand> {
  private readonly logger = new Logger(RepairLeakedVoucherTakesHandler.name);

  constructor(
    @Inject('IVoucherRepository') private readonly repo: IVoucherRepository,
    @Inject('IVoucherUsageStore') private readonly store: IVoucherUsageStore,
    @Inject(vouchersConfig.KEY) private readonly config: VouchersConfig,
  ) {}

  async execute(): Promise<{ cleared: number; returned: number }> {
    const stale = await this.store.listStaleTaken(
      this.config.takeGraceSeconds * 1000,
      BATCH_SIZE,
    );
    if (stale.length === 0) return { cleared: 0, returned: 0 };

    const saved = await this.repo.findExistingOrderIds(stale);
    let cleared = 0;
    let returned = 0;

    for (const orderId of stale) {
      try {
        if (saved.has(orderId)) {
          await this.store.untrack(orderId);
          cleared++;
          continue;
        }
        const taken = await this.store.readTaken(orderId);
        if (!taken) {
          await this.store.untrack(orderId); // only the watch-list entry was left
          cleared++;
        } else if (
          await this.store.undoTake(orderId, taken.voucherId, taken.userId)
        ) {
          returned++;
          this.logger.warn(
            `Order ${orderId} has no order in Postgres; its voucher use was given back in Redis`,
          );
        }
      } catch (error) {
        this.logger.error(
          `Could not repair the voucher use of order ${orderId}: ${(error as Error).message}`,
        );
      }
    }
    return { cleared, returned };
  }
}
