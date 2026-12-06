import { Logger, Module, type OnModuleInit } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

// Controllers
import {
  ProductController,
  CategoryController,
  AdminProductController,
  AdminCategoryController,
  AdminImportController,
  CatalogSitemapController,
  RecentlyViewedController,
} from './presentation/index.js';

// Handlers
import {
  CreateProductHandler,
  GetProductsHandler,
  GetProductByIdHandler,
  GetPublishedProductByIdHandler,
  SearchProductsHandler,
  GetProductFacetsHandler,
  GetProductCountsHandler,
  GetCategoryByIdHandler,
  GetCatalogSitemapHandler,
  CreateCategoryHandler,
  GetCategoriesHandler,
  DeleteCategoryHandler,
  MoveCategoryHandler,
  PublishProductHandler,
  UnpublishProductHandler,
  UpdateProductHandler,
  UpdateCategoryHandler,
  AddSkuHandler,
  RemoveSkuHandler,
  UpdateSkuPriceHandler,
  UpdateSkuImageHandler,
  SkuLookupService,
  RecentlyViewedService,
  SuggestProductsHandler,
  ProductSearchSyncListener,
  StartCsvImportHandler,
  ProcessCsvImportHandler,
  GetCsvImportStatusHandler,
  GetCsvImportErrorsHandler,
  SpuImportStrategy,
  SkuImportStrategy,
  VoucherImportStrategy,
  CsvImportJobHandler,
  SyncProductsToEsHandler,
  ProductSearchBulkSyncJobHandler,
  UploadProductImageHandler,
  UploadProductImagesHandler,
} from './application/index.js';

import { RECENTLY_VIEWED_STORE } from './domain/index.js';

// Repositories & Services
import {
  PrismaProductRepository,
  PrismaCategoryRepository,
  PrismaCsvImportRepository,
  ElasticsearchCatalogService,
  RedisRecentlyViewedStore,
} from './infrastructure/index.js';

const CommandHandlers = [
  CreateProductHandler,
  CreateCategoryHandler,
  DeleteCategoryHandler,
  MoveCategoryHandler,
  PublishProductHandler,
  UnpublishProductHandler,
  UpdateProductHandler,
  UpdateCategoryHandler,
  AddSkuHandler,
  RemoveSkuHandler,
  UpdateSkuPriceHandler,
  UpdateSkuImageHandler,
  StartCsvImportHandler,
  ProcessCsvImportHandler,
  SyncProductsToEsHandler,
  UploadProductImageHandler,
  UploadProductImagesHandler,
];
const QueryHandlers = [
  GetProductsHandler,
  GetProductByIdHandler,
  GetPublishedProductByIdHandler,
  SearchProductsHandler,
  GetProductFacetsHandler,
  GetProductCountsHandler,
  GetCategoriesHandler,
  GetCategoryByIdHandler,
  GetCatalogSitemapHandler,
  SuggestProductsHandler,
  GetCsvImportStatusHandler,
  GetCsvImportErrorsHandler,
];

@Module({
  imports: [CqrsModule],
  controllers: [
    ProductController,
    CategoryController,
    AdminProductController,
    AdminCategoryController,
    AdminImportController,
    CatalogSitemapController,
    RecentlyViewedController,
  ],
  providers: [
    // Repositories
    {
      provide: 'IProductRepository',
      useClass: PrismaProductRepository,
    },
    {
      provide: 'ICategoryRepository',
      useClass: PrismaCategoryRepository,
    },
    {
      provide: 'ICsvImportRepository',
      useClass: PrismaCsvImportRepository,
    },
    {
      provide: RECENTLY_VIEWED_STORE,
      useClass: RedisRecentlyViewedStore,
    },
    // Strategies
    SpuImportStrategy,
    SkuImportStrategy,
    VoucherImportStrategy,
    // Job Handlers
    CsvImportJobHandler,
    ProductSearchBulkSyncJobHandler,
    // Services
    ElasticsearchCatalogService,
    ProductSearchSyncListener,
    SkuLookupService,
    RecentlyViewedService,
    // Handlers
    ...CommandHandlers,
    ...QueryHandlers,
  ],
  exports: [SkuLookupService, ElasticsearchCatalogService], // the cart reads many SKUs at once with it
})
export class CatalogModule implements OnModuleInit {
  private readonly logger = new Logger(CatalogModule.name);

  constructor(private readonly esCatalogService: ElasticsearchCatalogService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.esCatalogService.ensureIndexExists();
    } catch (error) {
      // Do not fail application startup when Elasticsearch is offline; queries fall back to PostgreSQL.
      this.logger.warn(
        `Could not ensure Elasticsearch index on startup: ${(error as Error).message}`,
      );
    }
  }
}
