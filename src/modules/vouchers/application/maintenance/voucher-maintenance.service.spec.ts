import { vi, describe, it, expect, beforeAll } from 'vitest';
import type { CommandBus } from '@nestjs/cqrs';
import { Logger } from '@nestjs/common';
import {
  CoreErrorCodes,
  DomainException,
  type LockService,
} from '@/core/index.js';
import type { VouchersConfig } from '../../vouchers.config.js';
import { RepairLeakedVoucherTakesCommand } from '../commands/repair-leaked-voucher-takes.command.js';
import { VoucherMaintenance } from './voucher-maintenance.service.js';

beforeAll(() => {
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

const setup = (
  seconds: number,
  run: (command: object) => unknown = () => undefined,
) => {
  const calls: string[] = [];
  const bus = {
    execute: vi.fn(async (command: object) => {
      calls.push(command.constructor.name);
      return run(command);
    }),
  };
  const lock = {
    run: vi.fn(
      async (_name: string, work: () => Promise<unknown>, _options?: object) =>
        work(),
    ),
  };
  const config = {
    maintenanceIntervalSeconds: seconds,
    takeGraceSeconds: 120,
  } as VouchersConfig;
  const maintenance = new VoucherMaintenance(
    bus as unknown as CommandBus,
    lock as unknown as LockService,
    config,
  );
  return { maintenance, calls, bus, lock };
};

describe('VoucherMaintenance', () => {
  it('runs the repair of leaked voucher uses, under a lock it does not wait for', async () => {
    const s = setup(0);

    await s.maintenance.runOnce();

    expect(s.calls).toEqual([RepairLeakedVoucherTakesCommand.name]);
    expect(s.lock.run.mock.calls[0][0]).toBe('voucher:maintenance');
    expect(s.lock.run.mock.calls[0][2]).toMatchObject({ waitMs: 0 });
  });

  it('skips the round quietly when another copy holds the lock', async () => {
    const s = setup(0);
    s.lock.run.mockRejectedValueOnce(
      new DomainException(CoreErrorCodes.RESOURCE_BUSY),
    );

    await expect(s.maintenance.runOnce()).resolves.toBeUndefined();

    expect(s.calls).toEqual([]);
  });

  it('never throws: a failing repair is logged and the next round tries again', async () => {
    const s = setup(0, () => {
      throw new Error('Redis down');
    });

    await expect(s.maintenance.runOnce()).resolves.toBeUndefined();
    await expect(s.maintenance.runOnce()).resolves.toBeUndefined();

    expect(s.calls).toHaveLength(2);
  });

  it('does not start a timer when the interval is 0, and starts one (and stops it) otherwise', async () => {
    vi.useFakeTimers();
    try {
      const off = setup(0);
      off.maintenance.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(5000);
      expect(off.calls).toEqual([]);

      const on = setup(1);
      on.maintenance.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(1100);
      expect(on.calls).toHaveLength(1);
      on.maintenance.onModuleDestroy();
      await vi.advanceTimersByTimeAsync(5000);
      expect(on.calls).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
