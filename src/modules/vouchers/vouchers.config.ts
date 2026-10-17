import { registerAs, type ConfigType } from '@nestjs/config';

/**
 * Voucher settings, parsed once at boot. `validateEnv` has already guaranteed that every value
 * that is set is a whole number in range, so nothing downstream re-parses env strings. Tests
 * override this object with small values.
 */
export const vouchersConfig = registerAs('vouchers', () => ({
  // How often the sweep runs that gives back uses taken by an order that was never saved.
  // 0 switches it off.
  maintenanceIntervalSeconds: Number(
    process.env.VOUCHER_MAINTENANCE_INTERVAL_SECONDS ?? 60,
  ),
  // How old a "took a use" record must be before it counts as left behind by a dead process.
  // Must be longer than the slowest order request.
  takeGraceSeconds: Number(process.env.VOUCHER_TAKE_GRACE_SECONDS ?? 120),
}));

export type VouchersConfig = ConfigType<typeof vouchersConfig>;
