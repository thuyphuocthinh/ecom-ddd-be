import { Inject, Injectable } from '@nestjs/common';
import { LockService } from '@/core/index.js';
import type {
  IVoucherRepository,
  IVoucherUsageStore,
} from '../../domain/index.js';

/**
 * Gives Redis a counter again for the ones it lost, from what the orders say: the uses of a
 * voucher are the orders that carry it and have not given their use back.
 *
 * Rebuilding is several steps across two systems (count in Postgres, write Redis), so a Lua script
 * cannot make it indivisible. Two requests that find a counter missing at the same moment could
 * both rebuild, and the slower one would overwrite a number that a customer's take had already
 * raised, handing out one use too many. So it works under a lock per counter, and writes only if
 * Redis still has no number ("set if absent"). Nothing on the normal path takes this lock: it is
 * only here when Redis lost its counters.
 *
 * Inside one server process, requests that need the same counter at the same moment share ONE
 * rebuild instead of each waiting for the lock (the lock is polled every 50 ms, so hundreds of
 * waiters in one process would finish one per round). The lock still keeps different servers from
 * rebuilding the same counter at once.
 */
@Injectable()
export class VoucherUsageRebuilder {
  private readonly running = new Map<string, Promise<void>>();

  constructor(
    @Inject('IVoucherRepository') private readonly repo: IVoucherRepository,
    @Inject('IVoucherUsageStore') private readonly store: IVoucherUsageStore,
    private readonly locks: LockService,
  ) {}

  /** Makes sure Redis has the all-users counter of a voucher. */
  rebuildTotal(voucherId: string): Promise<void> {
    return this.shared(`total:${voucherId}`, async () => {
      const current = (await this.store.peek([{ voucherId, userId: '' }])).get(
        voucherId,
      );
      if (current?.used !== null && current?.used !== undefined) return; // somebody just rebuilt it
      await this.store.setUsedIfAbsent(
        voucherId,
        await this.repo.countUses(voucherId),
      );
    });
  }

  /** Makes sure Redis has the counter of one user for a voucher. */
  rebuildForUser(voucherId: string, userId: string): Promise<void> {
    return this.shared(`user:${voucherId}:${userId}`, async () => {
      const current = (await this.store.peek([{ voucherId, userId }])).get(
        voucherId,
      );
      if (current?.usedByUser !== null && current?.usedByUser !== undefined) {
        return; // somebody just rebuilt it
      }
      await this.store.setUsedByUserIfAbsent(
        voucherId,
        userId,
        await this.repo.countUsesByUser(voucherId, userId),
      );
    });
  }

  /** Joins the rebuild of this counter that is already running here, or starts it. */
  private shared(name: string, work: () => Promise<void>): Promise<void> {
    const running = this.running.get(name);
    if (running) return running;

    // A failure is shared by everyone who joined and is not remembered: the next call starts over
    const started = this.locks
      .run(`voucher:rebuild:${name}`, work)
      .finally(() => this.running.delete(name));
    this.running.set(name, started);
    return started;
  }
}
