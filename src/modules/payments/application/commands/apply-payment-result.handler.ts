import { CommandBus, CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import {
  ChargeStatus,
  DuplicateInboxMessageError,
  Payment,
  paymentFailedEvent,
  paymentSucceededEvent,
  PaymentStatus,
  statusesBefore,
  type IInboxStore,
  type InboxRecordRef,
  type IPaymentRepository,
} from '../../domain/index.js';
import { FinishPaidPaymentCommand } from './finish-paid-payment.command.js';
import { ReopenOrderCommand } from '../../../orders/application/index.js';
import { ApplyPaymentResultCommand } from './apply-payment-result.command.js';

export const ApplyResult = {
  /** The payment changed (money came in, or it failed). */
  APPLIED: 'APPLIED',
  /** A message with this id was handled before. */
  DUPLICATE: 'DUPLICATE',
  /** The gateway talks about a charge that is not ours. */
  UNKNOWN_PAYMENT: 'UNKNOWN_PAYMENT',
  /** The payment is already past this (a late or repeated report): nothing changed. */
  IGNORED: 'IGNORED',
} as const;
export type ApplyResult = (typeof ApplyResult)[keyof typeof ApplyResult];

/**
 * Handles the gateway's answer about a charge, whether delivered by a webhook or asked by the
 * sweep. A webhook carries an `eventId`: it is noted in the inbox atomically in the same database
 * transaction as the payment status change so that a repeat from the gateway is a DUPLICATE, while
 * crash windows never leave orphan inbox notes or lost state mutations (200Lab Bài 08 & 15).
 *
 * A sweep carries no `eventId`: it moves the payment without touching the inbox.
 */
@CommandHandler(ApplyPaymentResultCommand)
export class ApplyPaymentResultHandler implements ICommandHandler<
  ApplyPaymentResultCommand,
  ApplyResult
> {
  private readonly logger = new Logger(ApplyPaymentResultHandler.name);

  constructor(
    @Inject('IPaymentRepository')
    private readonly payments: IPaymentRepository,
    @Inject('IInboxStore') private readonly inbox: IInboxStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute(command: ApplyPaymentResultCommand): Promise<ApplyResult> {
    try {
      return await this.apply(command);
    } catch (error) {
      if (error instanceof DuplicateInboxMessageError) {
        return ApplyResult.DUPLICATE;
      }
      throw error;
    }
  }

  private async apply(
    command: ApplyPaymentResultCommand,
  ): Promise<ApplyResult> {
    const payment = await this.payments.findByProviderRef(
      command.provider,
      command.providerRef,
    );
    if (!payment) {
      // Early Webhook: Not found yet (transient race condition before attachCharge, or not ours).
      // Since inbox message has NOT been recorded yet, gateway retry will be welcomed when payment arrives.
      this.logger.warn(
        `A report from ${command.provider} about a charge we do not know (${command.status})`,
      );
      return ApplyResult.UNKNOWN_PAYMENT;
    }

    const source = `webhook:${command.provider}`;
    const inboxRef: InboxRecordRef | undefined =
      command.eventId !== undefined
        ? { source, messageId: command.eventId }
        : undefined;

    return command.status === ChargeStatus.PAID
      ? this.paid(payment, command.amount, inboxRef)
      : this.failed(payment, inboxRef);
  }

  private async paid(
    payment: Payment,
    collected: number,
    inbox?: InboxRecordRef,
  ): Promise<ApplyResult> {
    if (!(collected > 0)) {
      this.logger.error(
        `Payment ${payment.id}: the gateway says it was paid but took ${collected}; ignored`,
      );
      return ApplyResult.IGNORED;
    }
    const moved = await this.payments.transition(
      payment.id,
      statusesBefore(PaymentStatus.SUCCEEDED),
      PaymentStatus.SUCCEEDED,
      paymentSucceededEvent(payment, collected),
      { paidAmount: collected, inbox },
    );
    if (!moved) return ApplyResult.IGNORED;

    // The order is the next step; if it fails the sweep finishes it
    try {
      await this.commandBus.execute(new FinishPaidPaymentCommand(moved.id));
    } catch (error) {
      this.logger.error(
        `Payment ${moved.id} is paid but finishing it failed (${(error as Error).message}); the sweep will`,
      );
    }
    return ApplyResult.APPLIED;
  }

  private async failed(
    payment: Payment,
    inbox?: InboxRecordRef,
  ): Promise<ApplyResult> {
    const moved = await this.payments.transition(
      payment.id,
      [PaymentStatus.INITIATED],
      PaymentStatus.FAILED,
      paymentFailedEvent(payment),
      { inbox },
    );
    if (!moved) return ApplyResult.IGNORED;

    // The customer may try again: the order goes back to PENDING (it may not be waiting any more)
    try {
      await this.commandBus.execute(new ReopenOrderCommand(payment.orderId));
    } catch (error) {
      this.logger.warn(
        `Order ${payment.orderId} was not opened again after payment ${payment.id} failed (${(error as Error).message})`,
      );
    }
    return ApplyResult.APPLIED;
  }
}
