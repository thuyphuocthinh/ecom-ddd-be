import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ClsModule } from 'nestjs-cls';
import { AppController } from './app.controller.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { LocationsModule } from './modules/locations/locations.module.js';
import { CartModule } from './modules/cart/cart.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { VouchersModule } from './modules/vouchers/vouchers.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { BackupModule } from './modules/backup/backup.module.js';
import { ShippingModule } from './modules/shipping/shipping.module.js';
import { SupportModule } from './modules/support/support.module.js';
import { AiAssistantModule } from './modules/ai-assistant/ai-assistant.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { validateEnv } from './core/config/env.validation.js';
import { resolveCorrelationId } from './core/utils/correlation-id.util.js';
import { DatabaseModule } from './core/infrastructure/database/database.module.js';
import { RedisModule } from './core/infrastructure/redis/redis.module.js';
import { IdempotencyModule } from './core/infrastructure/redis/idempotency/idempotency.module.js';
import { RateLimitModule } from './core/infrastructure/redis/rate-limit/rate-limit.module.js';
import { LockModule } from './core/infrastructure/redis/lock/lock.module.js';
import { TokenModule } from './core/infrastructure/redis/token/token.module.js';
import { JobQueueModule } from './core/infrastructure/messaging/jobs/job-queue.module.js';
import { EventBusModule } from './core/infrastructure/messaging/events/event-bus.module.js';
import { EmailModule } from './core/infrastructure/email/email.module.js';
import { ImageStorageModule } from './core/infrastructure/storage/image-storage.module.js';
import { ElasticsearchModule } from './core/infrastructure/elasticsearch/elasticsearch.module.js';
import { WebSocketModule } from './core/infrastructure/websocket/websocket.module.js';
import { TurnstileModule } from './core/infrastructure/security/turnstile/turnstile.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ScheduleModule.forRoot(),
    ClsModule.forRoot({
      global: true,
      middleware: {
        mount: true,
        generateId: true,
        idGenerator: resolveCorrelationId,
      },
    }),
    DatabaseModule,
    RedisModule,
    IdempotencyModule,
    RateLimitModule,
    TokenModule,
    LockModule,
    JobQueueModule,
    EventBusModule,
    EmailModule,
    ImageStorageModule,
    ElasticsearchModule,
    WebSocketModule,
    TurnstileModule,
    UsersModule,
    AuthModule,
    CatalogModule,
    InventoryModule,
    LocationsModule,
    CartModule,
    OrdersModule,
    PaymentsModule,
    VouchersModule,
    DashboardModule,
    BackupModule,
    ShippingModule,
    SupportModule,
    AiAssistantModule,
    NotificationsModule,
    ReviewsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
