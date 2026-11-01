import { randomUUID } from 'crypto';

/** Cấu trúc draft sự kiện Outbox chuẩn của ecom-api */
export interface OutboxEventDraft {
  id: string;
  type: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

/** Tên sự kiện chuẩn theo quy ước: <module>.<action> */
export const PRODUCT_CREATED = 'product.created';
export const PRODUCT_UPDATED = 'product.updated';
export const PRODUCT_PUBLISHED = 'product.published';
export const PRODUCT_UNPUBLISHED = 'product.unpublished';
export const PRODUCT_DELETED = 'product.deleted';

/** Pattern lắng nghe toàn bộ sự kiện của product */
export const PRODUCT_EVENTS_PATTERN = 'product.*';

/** Tên hàng đợi Consumer trên RabbitMQ EventBus theo quy ước: <module>.<purpose> */
export const PRODUCT_SEARCH_SYNC_CONSUMER = 'catalog.search-sync';

export function productCreatedEvent(productId: string): OutboxEventDraft {
  return {
    id: randomUUID(),
    type: PRODUCT_CREATED,
    aggregateId: productId,
    payload: { productId },
  };
}

export function productUpdatedEvent(productId: string): OutboxEventDraft {
  return {
    id: randomUUID(),
    type: PRODUCT_UPDATED,
    aggregateId: productId,
    payload: { productId },
  };
}

export function productPublishedEvent(productId: string): OutboxEventDraft {
  return {
    id: randomUUID(),
    type: PRODUCT_PUBLISHED,
    aggregateId: productId,
    payload: { productId },
  };
}

export function productUnpublishedEvent(productId: string): OutboxEventDraft {
  return {
    id: randomUUID(),
    type: PRODUCT_UNPUBLISHED,
    aggregateId: productId,
    payload: { productId },
  };
}

export function productDeletedEvent(productId: string): OutboxEventDraft {
  return {
    id: randomUUID(),
    type: PRODUCT_DELETED,
    aggregateId: productId,
    payload: { productId },
  };
}
