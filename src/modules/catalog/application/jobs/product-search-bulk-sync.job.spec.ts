import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  PRODUCT_SEARCH_BULK_SYNC,
  ProductSearchBulkSyncJobHandler,
} from './product-search-bulk-sync.job.js';
import { SyncProductsToEsCommand } from '../commands/sync-products-to-es.command.js';

describe('ProductSearchBulkSyncJobHandler', () => {
  let mockJobQueue: any;
  let mockCommandBus: any;
  let handler: ProductSearchBulkSyncJobHandler;

  beforeEach(() => {
    mockJobQueue = {
      register: vi.fn(),
    };
    mockCommandBus = {
      execute: vi.fn().mockResolvedValue(undefined),
    };
    handler = new ProductSearchBulkSyncJobHandler(mockJobQueue, mockCommandBus);
  });

  it('registers job handler on module init', () => {
    handler.onModuleInit();
    expect(mockJobQueue.register).toHaveBeenCalledWith(
      PRODUCT_SEARCH_BULK_SYNC,
      expect.any(Function),
    );
  });

  it('delegates execution to CommandBus with SyncProductsToEsCommand', async () => {
    await handler.handle({ productIds: ['p1', 'p2'] });

    expect(mockCommandBus.execute).toHaveBeenCalledTimes(1);
    const command = mockCommandBus.execute.mock.calls[0][0];
    expect(command).toBeInstanceOf(SyncProductsToEsCommand);
    expect(command.productIds).toEqual(['p1', 'p2']);
  });

  it('does not dispatch command when productIds array is empty', async () => {
    await handler.handle({ productIds: [] });
    expect(mockCommandBus.execute).not.toHaveBeenCalled();
  });
});
