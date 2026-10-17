import { Inject, Injectable } from '@nestjs/common';
import { VoucherErrorCodes } from '@/core/index.js';
import {
  VoucherDomainException,
  type IVoucherUsageStore,
} from '../../domain/index.js';
import { VoucherUsageRebuilder } from './voucher-usage-rebuilder.service.js';

/** How many uses of a voucher are taken, in total and by one user. */
export interface VoucherUsage {
  used: number;
  usedByUser: number;
}

// Each pass reads Redis once; a pass is repeated only after rebuilding counters Redis had lost
const MAX_PASSES = 3;

/**
 * Reads the counters of many vouchers in ONE round trip to Redis (not one call per voucher), and
 * rebuilds from the orders the ones Redis has lost. Changes nothing a customer can see: this is
 * what the preview and the list use, the real take is the Lua script.
 */
@Injectable()
export class VoucherUsageReader {
  constructor(
    @Inject('IVoucherUsageStore') private readonly store: IVoucherUsageStore,
    private readonly rebuilder: VoucherUsageRebuilder,
  ) {}

  async read(
    userId: string,
    voucherIds: ReadonlyArray<string>,
  ): Promise<Map<string, VoucherUsage>> {
    const entries = [...voucherIds].sort().map((voucherId) => ({
      voucherId,
      userId,
    }));

    for (let pass = 1; pass <= MAX_PASSES; pass++) {
      const counters = await this.store.peek(entries);
      const usage = new Map<string, VoucherUsage>();
      let rebuilt = false;

      // Always in the same order (by voucher id), so two readers can never wait on each other
      for (const { voucherId } of entries) {
        const counter = counters.get(voucherId);
        if (counter?.used === null || counter?.used === undefined) {
          await this.rebuilder.rebuildTotal(voucherId);
          rebuilt = true;
        }
        if (counter?.usedByUser === null || counter?.usedByUser === undefined) {
          await this.rebuilder.rebuildForUser(voucherId, userId);
          rebuilt = true;
        }
        if (!rebuilt && counter) {
          usage.set(voucherId, {
            used: counter.used as number,
            usedByUser: counter.usedByUser as number,
          });
        }
      }
      if (!rebuilt) return usage;
    }
    throw new VoucherDomainException(VoucherErrorCodes.UNAVAILABLE);
  }
}
