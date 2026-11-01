import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

// Controllers
import {
  ProductController,
  CategoryController,
  AdminProductController,
  AdminCategoryController,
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
  SkuLookupService,
  SuggestProductsHandler,
  ProductSearchSyncListener,
} from './application/index.js';

// Repositories & Services
import {
  PrismaProductRepository,
  PrismaCategoryRepository,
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
];

@Module({
  imports: [CqrsModule],
  controllers: [
    ProductController,
    CategoryController,
    AdminProductController,
    AdminCategoryController,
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
