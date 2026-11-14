import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

// Controllers
import {
  ProductController,
  CategoryController,
  AdminProductController,
  AdminCategoryController,
  AdminImportController,
  CatalogSitemapController,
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

// Repositories & Services
import {
  PrismaProductRepository,
  PrismaCategoryRepository,
  PrismaCsvImportRepository,
  ElasticsearchCatalogService,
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
    // Handlers
    ...CommandHandlers,
    ...QueryHandlers,
  ],
  exports: [SkuLookupService, ElasticsearchCatalogService], // the cart reads many SKUs at once with it
})
export class CatalogModule {}
