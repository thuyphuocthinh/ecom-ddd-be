import { Controller, Get, HttpCode, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { QueryBus } from '@nestjs/cqrs';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import {
  GetCatalogSitemapQuery,
  type SitemapEntry,
} from '../../application/index.js';

@ApiTags('Catalog - SEO')
@Controller('catalog')
export class CatalogSitemapController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('sitemap-data')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get catalog sitemap data for SSR & search engine indexing',
    description:
      'Returns all active categories and published products with their slug, lastmod, changefreq, and priority for Next.js sitemap.xml generation.',
  })
  @ApiResponse({
    status: 200,
    description: 'Sitemap data retrieved successfully',
  })
  async getSitemapData(
    @Res({ passthrough: true }) res: Response,
  ): Promise<SitemapEntry[]> {
    res.setHeader(
      'Cache-Control',
      'public, max-age=3600, stale-while-revalidate=86400',
    );
    return this.queryBus.execute<GetCatalogSitemapQuery, SitemapEntry[]>(
      new GetCatalogSitemapQuery(),
    );
  }
}
