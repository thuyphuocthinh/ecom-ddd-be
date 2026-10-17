export enum VoucherType {
  /** Take a fixed amount off the goods. */
  FIXED_AMOUNT = 'FIXED_AMOUNT',
  /** Take a whole percent (1 to 100) off the goods, at most `maxDiscount` when that is set. */
  PERCENTAGE = 'PERCENTAGE',
}
