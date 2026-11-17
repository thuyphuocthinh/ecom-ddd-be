import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject, Logger, Optional } from '@nestjs/common';
import type {
  IProductRepository,
  ICategoryRepository,
} from '../../domain/index.js';
import { GetCatalogSitemapQuery } from './get-catalog-sitemap.query.js';
import { RedisService, CACHE } from '@/core/index.js';

export interface SitemapEntry {
  loc: string;
  lastmod: string;
  changefreq:
    'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';
  priority: number;
}

const SITEMAP_TTL_SECONDS = 4 * 60 * 60; // 4 hours

@QueryHandler(GetCatalogSitemapQuery)
export class GetCatalogSitemapHandler implements IQueryHandler<
  GetCatalogSitemapQuery,
  SitemapEntry[]
> {
  private readonly logger = new Logger(GetCatalogSitemapHandler.name);

  constructor(
    @Inject('IProductRepository')
    private readonly productRepo: IProductRepository,
    @Inject('ICategoryRepository')
    private readonly categoryRepo: ICategoryRepository,
    @Optional()
    private readonly redis?: RedisService,
  ) {}

  async execute(): Promise<SitemapEntry[]> {
    const cacheKey = CACHE.CATALOG.KEYS.SITEMAP;

    if (this.redis) {
      try {
        const cached = await this.redis.get<SitemapEntry[]>(cacheKey);
        if (cached && Array.isArray(cached) && cached.length > 0) {
          this.logger.debug(`Sitemap cache hit: ${cached.length} entries`);
          return cached;
        }
      } catch (err) {
        this.logger.warn(
          `Failed to read sitemap from Redis: ${(err as Error).message}`,
        );
      }
    }

    this.logger.debug('Sitemap cache miss, querying database...');
    const [categories, products] = await Promise.all([
      this.categoryRepo.findSitemapData(),
      this.productRepo.findSitemapData(),
    ]);

    const categoryEntries: SitemapEntry[] = categories.map((c) => ({
      loc: `/categories/${c.slug}`,
      lastmod:
        c.updatedAt instanceof Date
          ? c.updatedAt.toISOString()
          : new Date(c.updatedAt).toISOString(),
      changefreq: 'daily',
      priority: 0.8,
    }));

    const productEntries: SitemapEntry[] = products.map((p) => ({
      loc: `/products/${p.slug}`,
      lastmod:
        p.updatedAt instanceof Date
          ? p.updatedAt.toISOString()
          : new Date(p.updatedAt).toISOString(),
      changefreq: 'weekly',
      priority: 1.0,
    }));

    const result = [...categoryEntries, ...productEntries];

    if (this.redis) {
      try {
        await this.redis.set(cacheKey, result, SITEMAP_TTL_SECONDS);
        this.logger.debug(
          `Sitemap cached successfully (${result.length} entries, TTL: ${SITEMAP_TTL_SECONDS}s)`,
        );
      } catch (err) {
        this.logger.warn(
          `Failed to cache sitemap in Redis: ${(err as Error).message}`,
        );
      }
    }

    return result;
  }
}
