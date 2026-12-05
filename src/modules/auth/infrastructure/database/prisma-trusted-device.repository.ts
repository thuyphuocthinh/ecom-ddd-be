import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/core/index.js';
import type {
  AuthOutboxEventDraft,
  ITrustedDeviceRepository,
  TrustedDevice,
} from '../../domain/index.js';
import { TrustedDeviceMapper } from './trusted-device.mapper.js';

@Injectable()
export class PrismaTrustedDeviceRepository implements ITrustedDeviceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async recordVisit(
    device: TrustedDevice,
    alertOnNew?: AuthOutboxEventDraft,
  ): Promise<boolean> {
    const row = TrustedDeviceMapper.toPersistence(device);

    return this.prisma.$transaction(async (tx) => {
      const result = await tx.$queryRaw<Array<{ inserted: boolean }>>`
        INSERT INTO "TrustedDevice" (
          "id", "userId", "deviceId", "deviceName", "ipAddress", "trustedAt", "lastSeenAt"
        )
        VALUES (
          ${row.id}, ${row.userId}, ${row.deviceId}, ${row.deviceName},
          ${row.ipAddress}, ${row.trustedAt}, ${row.lastSeenAt}
        )
        ON CONFLICT ("userId", "deviceId") DO UPDATE
        SET
          "deviceName" = EXCLUDED."deviceName",
          "ipAddress"  = EXCLUDED."ipAddress",
          "lastSeenAt" = EXCLUDED."lastSeenAt"
        RETURNING (xmax = 0) AS "inserted"
      `;

      const isNew = Boolean(result[0]?.inserted);
      if (isNew && alertOnNew) {
        await this.writeOutboxEvent(tx, alertOnNew);
      }
      return isNew;
    });
  }

  async enqueueAlert(event: AuthOutboxEventDraft): Promise<void> {
    await this.writeOutboxEvent(this.prisma, event);
  }

  async untrustMany(userId: string, deviceIds: string[]): Promise<void> {
    if (deviceIds.length === 0) return;
    await this.prisma.trustedDevice.deleteMany({
      where: {
        userId,
        deviceId: { in: deviceIds },
      },
    });
  }

  async claimAlertInbox(source: string, messageId: string): Promise<boolean> {
    const affected = await this.prisma.$executeRaw`
      INSERT INTO "InboxMessage" ("source", "messageId")
      VALUES (${source}, ${messageId})
      ON CONFLICT DO NOTHING
    `;
    return affected > 0;
  }

  async releaseAlertInbox(source: string, messageId: string): Promise<void> {
    await this.prisma.inboxMessage.deleteMany({
      where: { source, messageId },
    });
  }

  private writeOutboxEvent(
    db: Prisma.TransactionClient | PrismaService,
    event: AuthOutboxEventDraft,
  ) {
    return db.outboxEvent.create({
      data: {
        id: event.id,
        type: event.type,
        aggregateId: event.aggregateId,
        payload: event.payload as Prisma.InputJsonValue,
      },
    });
  }
}
