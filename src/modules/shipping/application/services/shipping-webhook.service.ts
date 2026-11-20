import { Injectable, Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { PrismaService } from '@/core/index.js';
import { GhnShippingGateway } from '../../infrastructure/gateways/ghn-shipping.gateway.js';
import { GhnStatusMapper } from '../../domain/services/ghn-status.mapper.js';
import { ShipmentStatus } from '../../domain/enums/shipment-status.enum.js';
import { DeliverOrderCommand } from '../../../orders/application/commands/shipping-commands.js';
import type { GhnWebhookPayload } from '../../presentation/controllers/shipping-webhook.controller.js';

@Injectable()
export class ShippingWebhookService {
  private readonly logger = new Logger(ShippingWebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: GhnShippingGateway,
    private readonly commandBus: CommandBus,
  ) {}

  /**
   * Xử lý webhook cập nhật trạng thái từ GHN.
   * Áp dụng Transactional Inbox Pattern để đảm bảo tính Idempotent 100%.
   */
  async handleGhnEvent(
    payload: GhnWebhookPayload,
    incomingToken?: string,
  ): Promise<{ received: boolean }> {
    // 1. Gateway xác thực (quăng ShippingDomainException SHP-009 / SHP-010 nếu sai)
    this.gateway.verifyWebhook(incomingToken);

    const { OrderCode, Status } = payload;
    const targetStatus = GhnStatusMapper.toDomainStatus(Status);
    if (!targetStatus) {
      this.logger.warn(
        `[GHN Webhook] Bỏ qua trạng thái không hỗ trợ: ${Status}`,
      );
      return { received: true };
    }

    // 2. Chống xử lý lặp bằng Transactional Inbox Pattern (Bảng InboxMessage trong Postgres)
    // Tương tự cơ chế của module payments (200Lab Bài 08 & 15)
    return this.prisma.$transaction(async (tx) => {
      const source = 'webhook:ghn';
      const messageId = `${OrderCode}:${targetStatus}`;

      const inserted = await tx.$executeRaw`
        INSERT INTO "InboxMessage" ("source", "messageId")
        VALUES (${source}, ${messageId})
        ON CONFLICT DO NOTHING
      `;

      if (inserted === 0) {
        this.logger.log(
          `[GHN Webhook] Event trùng lặp đã được ghi nhận trước đó: ${messageId}`,
        );
        return { received: true };
      }

      // 3. Cập nhật trạng thái Shipment
      const shipment = await tx.shipment.findUnique({
        where: { trackingCode: OrderCode },
      });

      if (!shipment) {
        this.logger.warn(`[GHN Webhook] Không tìm thấy vận đơn: ${OrderCode}`);
        return { received: true };
      }

      await tx.shipment.update({
        where: { trackingCode: OrderCode },
        data: { status: targetStatus },
      });

      // 4. Nếu giao hàng thành công: Ủy quyền sang module Orders qua CommandBus
      if (targetStatus === ShipmentStatus.DELIVERED) {
        this.logger.log(
          `[GHN Webhook] Vận đơn #${OrderCode} hoàn tất -> Gửi DeliverOrderCommand cho đơn #${shipment.orderId}`,
        );
        await this.commandBus.execute(
          new DeliverOrderCommand(shipment.orderId),
        );
      }

      return { received: true };
    });
  }
}
