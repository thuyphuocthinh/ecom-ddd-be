import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { ElasticsearchService } from './elasticsearch.service.js';

describe('ElasticsearchService', () => {
  let configServiceMock: Partial<ConfigService>;
  let service: ElasticsearchService;

  beforeEach(() => {
    configServiceMock = {
      get: vi.fn((key: string) => {
        if (key === 'ELASTICSEARCH_NODE') return 'http://127.0.0.1:9200';
        if (key === 'ELASTICSEARCH_REQUEST_TIMEOUT_MS') return 3000;
        return undefined;
      }) as any,
    };
    service = new ElasticsearchService(configServiceMock as ConfigService);
  });

  it('should initialize Client and expose client getter', () => {
    expect(service.client).toBeDefined();
    expect(typeof service.client.search).toBe('function');
  });

  it('should return true when ping succeeds', async () => {
    vi.spyOn(service.client, 'ping').mockResolvedValue(true as any);
    const result = await service.ping();
    expect(result).toBe(true);
  });

  it('should return false when ping fails without throwing', async () => {
    vi.spyOn(service.client, 'ping').mockRejectedValue(
      new Error('Connection refused'),
    );
    const result = await service.ping();
    expect(result).toBe(false);
  });

  it('should close client on module destroy', async () => {
    const closeSpy = vi
      .spyOn(service.client, 'close')
      .mockResolvedValue(undefined as any);
    await service.onModuleDestroy();
    expect(closeSpy).toHaveBeenCalled();
  });
});
