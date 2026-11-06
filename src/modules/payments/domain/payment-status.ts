export enum PaymentStatus {
  /** The customer started paying and the gateway has not said how it went. */
  INITIATED = 'INITIATED',
  /** The money came in. */
  SUCCEEDED = 'SUCCEEDED',
  /** The gateway said the payment did not work. */
  FAILED = 'FAILED',
  /** The time to pay ran out and the gateway never said the money came in. */
  EXPIRED = 'EXPIRED',
  /** The money has to go back: the goods cannot be delivered, the amount was wrong, or the order was cancelled. */
  REFUND_PENDING = 'REFUND_PENDING',
  /** The money went back. */
  REFUNDED = 'REFUNDED',
}

/**
 * Every move a payment may make, strictly following an immutable directed acyclic graph (200Lab):
 *
 *   INITIATED ──▶ SUCCEEDED ──▶ REFUND_PENDING ──▶ REFUNDED
 *       │
 *       ├──▶ FAILED   (terminal: gateway rejected or cancelled)
 *       └──▶ EXPIRED  (terminal: hold time-out and gateway confirmed no payment)
 *
 * "One-way ticket": a payment moves only forward from INITIATED to terminal outcomes.
 * A payment is never failed on timeout; timeouts remain INITIATED until verified.
 * Once reached, FAILED and EXPIRED are terminal.
 */
export const TRANSITIONS: ReadonlyArray<
  readonly [PaymentStatus, PaymentStatus]
> = [
  [PaymentStatus.INITIATED, PaymentStatus.SUCCEEDED],
  [PaymentStatus.INITIATED, PaymentStatus.FAILED],
  [PaymentStatus.INITIATED, PaymentStatus.EXPIRED],
  [PaymentStatus.SUCCEEDED, PaymentStatus.REFUND_PENDING],
  [PaymentStatus.REFUND_PENDING, PaymentStatus.REFUNDED],
];

/** Statuses from which a payment can still move: those that lead somewhere. */
export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return TRANSITIONS.some(([f, t]) => f === from && t === to);
}

/** The statuses a payment may be in just before it becomes `to`. */
export function statusesBefore(to: PaymentStatus): PaymentStatus[] {
  return TRANSITIONS.filter(([, t]) => t === to).map(([f]) => f);
}
