// Domain — pure business primitives, no framework dependencies
export * from './domain/base/entity.base.js';
export * from './domain/base/aggregate-root.base.js';
export * from './domain/base/domain-event.base.js';
export * from './domain/base/value-object.base.js';
export * from './domain/exceptions/domain.exception.js';
export * from './domain/exceptions/error-codes.js';
export * from './domain/types/cursor-page.js';
export * from './domain/types/numbered-page.js';
export * from './domain/types/branded-id.js';
export * from './domain/types/cursor-token.js';
export * from './domain/types/permissions.js';

// HTTP — web-layer framework glue (filters, interceptors, shared DTOs, logging)
export * from './http/types/problem-details.js';
export * from './http/validation/validation-exception.factory.js';
export * from './http/validation/defensive-pagination.util.js';
export * from './http/filters/all-exceptions.filter.js';
export * from './http/interceptors/logging.interceptor.js';
export * from './http/interceptors/response.interceptor.js';
export * from './http/interceptors/rate-limit.interceptor.js';
export * from './http/interceptors/timeout.interceptor.js';
export * from './http/dtos/cursor-page-response.dto.js';
export * from './http/dtos/numbered-page-response.dto.js';
export * from './http/dtos/cursor-pagination-query.dto.js';
export * from './http/dtos/numbered-pagination-query.dto.js';
export * from './http/logging/app.logger.js';
export * from './http/guards/jwt-auth.guard.js';
export * from './http/guards/roles.guard.js';
export * from './http/guards/permissions.guard.js';
export * from './http/guards/max-body-size.guard.js';
export * from './http/pipes/validate-image.pipe.js';
export * from './http/decorators/rate-limit.decorator.js';
export * from './http/decorators/timeout.decorator.js';
export * from './http/decorators/idempotent.decorator.js';
export * from './http/interceptors/idempotency.interceptor.js';
export * from './http/decorators/current-user.decorator.js';
export * from './http/decorators/client-info.decorator.js';
export * from './http/decorators/roles.decorator.js';
export * from './http/decorators/require-permissions.decorator.js';
export * from './http/decorators/api-numbered-page-response.decorator.js';
export * from './http/interfaces/authenticated-request.interface.js';

// Infrastructure — external systems (DB, cache, message broker, idempotency)
export * from './infrastructure/http/third-party-http.util.js';
export * from './infrastructure/redis/cache.constants.js';
export * from './infrastructure/database/prisma.service.js';
export * from './infrastructure/database/database.module.js';
export * from './infrastructure/redis/redis.service.js';
export * from './infrastructure/redis/tiered-cache.service.js';
export * from './infrastructure/redis/role-permission-cache.service.js';
export * from './infrastructure/redis/redis.module.js';
export * from './infrastructure/messaging/rabbitmq/rabbitmq.service.js';
export * from './infrastructure/messaging/rabbitmq/rabbitmq.module.js';
export * from './infrastructure/redis/idempotency/index.js';
export * from './infrastructure/redis/rate-limit/rate-limit.service.js';
export * from './infrastructure/redis/rate-limit/rate-limit.module.js';
export * from './infrastructure/redis/token/token.store.js';
export * from './infrastructure/redis/lock/lock.service.js';
export * from './infrastructure/redis/lock/lock.module.js';
export * from './infrastructure/redis/token/token.module.js';
export * from './infrastructure/messaging/jobs/job-queue.port.js';
export * from './infrastructure/messaging/jobs/job-queue.module.js';
export * from './infrastructure/messaging/events/event-bus.port.js';
export * from './infrastructure/messaging/events/event-bus.module.js';
export * from './infrastructure/messaging/events/in-memory-event-bus.js';
export * from './infrastructure/messaging/jobs/job-payload-cipher.js';
export * from './infrastructure/email/email-sender.port.js';
export * from './infrastructure/email/email-dispatcher.port.js';
export * from './infrastructure/email/email-layout.js';
export * from './infrastructure/email/email-sender.factory.js';
export * from './infrastructure/email/log-email-sender.js';
export * from './infrastructure/email/smtp-email-sender.js';
export * from './infrastructure/email/email.module.js';
export * from './infrastructure/storage/image-storage.port.js';
export * from './infrastructure/storage/image-type.js';
export * from './infrastructure/storage/cloudinary-image-storage.js';
export * from './infrastructure/storage/unconfigured-image-storage.js';
export * from './infrastructure/storage/image-storage.factory.js';
export * from './infrastructure/storage/image-storage.module.js';

// Config — settings read from the environment
export * from './config/app.config.js';

// Utils — stateless pure functions
export * from './utils/snowflake.util.js';
export * from './utils/hash.util.js';
export * from './utils/time.util.js';
export * from './utils/string.util.js';
export * from './utils/correlation-id.util.js';
export * from './utils/ttl.util.js';
export * from './utils/csv.util.js';
export * from './utils/cursor-token.util.js';
export * from './utils/image.util.js';
export * from './utils/json.util.js';
export * from './utils/cookie.util.js';
