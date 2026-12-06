import {
  Category as PrismaCategory,
  Product as PrismaProduct,
  Sku as PrismaSku,
  ProductStatus as PrismaProductStatus,
  Prisma,
} from '@prisma/client';
import {
  Category,
  Product,
  ProductStatus,
  Sku,
  Price,
  SkuAttributes,
} from '../../../domain/index.js';

type MutableEntity<T> = {
  -readonly [P in keyof T]: T[P];
};
/**
 * Data Mapper (Theo chuẩn Clean Architecture / DDD)
 *
 * Đóng vai trò là "Thông dịch viên" giữa Database (Prisma) và Lõi nghiệp vụ (Domain Entities).
 * - Chiều Đọc (Từ DB lên): Bơm (Hydrate) dữ liệu thô từ Prisma thành các class Domain Entity (chứa logic).
 * - Chiều Ghi (Từ Code xuống DB): Gọt bỏ các hàm logic của Entity, lấy data thuần túy để Prisma lưu xuống DB.
 *
 * Mục đích: Giúp tầng Domain hoàn toàn độc lập, không bị phụ thuộc hay ô nhiễm bởi bất kỳ ORM nào (Prisma, TypeORM...).
 */
export class CatalogMapper {
  static toCategoryDomain(prismaCategory: PrismaCategory): Category {
    const category = new Category(
      {
        parentId: prismaCategory.parentId,
        name: prismaCategory.name,
        slug: prismaCategory.slug,
        path: prismaCategory.path,
        isActive: prismaCategory.isActive,
      },
      prismaCategory.id,
    );

    // Hydrate read-only fields safely. Wrapped in `new Date(...)` so this
    // also works when prismaCategory came back from the Redis cache as
    // plain JSON (dates arrive as ISO strings there, not Date instances).
    const mutableCategory = category as MutableEntity<Category>;
    mutableCategory.createdAt = new Date(prismaCategory.createdAt);
    mutableCategory.updatedAt = new Date(prismaCategory.updatedAt);

    return category;
  }

  static toCategoryPersistence(
    category: Category,
  ): Omit<PrismaCategory, 'createdAt' | 'updatedAt'> {
    return {
      id: category.id,
      parentId: category.parentId,
      name: category.name,
      slug: category.slug,
      path: category.path,
      isActive: category.getProps().isActive,
    };
  }

  static toProductDomain(
    prismaProduct: PrismaProduct & {
      skus?: PrismaSku[];
      category?: PrismaCategory | null;
    },
  ): Product {
    const statusMap: Record<PrismaProductStatus, ProductStatus> = {
      DRAFT: ProductStatus.DRAFT,
      PUBLISHED: ProductStatus.PUBLISHED,
      ARCHIVED: ProductStatus.ARCHIVED,
    };

    const skus = prismaProduct.skus
      ? prismaProduct.skus.map((s: PrismaSku) => this.toSkuDomain(s))
      : [];

    const product = new Product(
      {
        categoryId: prismaProduct.categoryId,
        categoryName: prismaProduct.category?.name ?? null,
        name: prismaProduct.name,
        slug: prismaProduct.slug,
        description: prismaProduct.description,
        thumbnail: prismaProduct.thumbnail,
        images: prismaProduct.images ?? [],
        status: statusMap[prismaProduct.status],
        skus,
        ratingAvg:
          prismaProduct.ratingAvg != null ? Number(prismaProduct.ratingAvg) : 0,
        reviewCount: prismaProduct.reviewCount ?? 0,
        version: prismaProduct.version,
      },
      prismaProduct.id,
    );

    // Same JSON-cache-safety note as toCategoryDomain above.
    const mutableProduct = product as MutableEntity<Product>;
    mutableProduct.createdAt = new Date(prismaProduct.createdAt);
    mutableProduct.updatedAt = new Date(prismaProduct.updatedAt);

    return product;
  }

  static toProductPersistence(
    product: Product,
  ): Omit<
    PrismaProduct,
    'createdAt' | 'updatedAt' | 'ratingAvg' | 'reviewCount'
  > {
    const statusMap: Record<ProductStatus, PrismaProductStatus> = {
      [ProductStatus.DRAFT]: 'DRAFT',
      [ProductStatus.PUBLISHED]: 'PUBLISHED',
      [ProductStatus.ARCHIVED]: 'ARCHIVED',
    };

    return {
      id: product.id,
      categoryId: product.categoryId,
      name: product.name,
      slug: product.slug,
      description: product.getProps().description || null,
      thumbnail: product.getProps().thumbnail || null,
      images: product.getProps().images || [],
      status: statusMap[product.status],
      version: product.version,
      // Worked out from the SKUs each time, so it cannot drift from them
      minPrice:
        product.minPrice === null ? null : new Prisma.Decimal(product.minPrice),
    };
  }

  static toSkuDomain(prismaSku: PrismaSku): Sku {
    const sku = new Sku(
      {
        productId: prismaSku.productId,
        price: Price.fromDecimal(prismaSku.price),
        // A row from the product cache that was written before this column existed has none
        compareAtPrice:
          prismaSku.compareAtPrice == null
            ? null
            : Price.fromDecimal(prismaSku.compareAtPrice),
        attributes: SkuAttributes.create(
          prismaSku.attributes as Record<string, string>,
        ),
        skuCode: prismaSku.skuCode,
        barcode: prismaSku.barcode,
        imageUrl: prismaSku.imageUrl ?? null,
      },
      prismaSku.id,
    );

    const mutableSku = sku as MutableEntity<Sku>;
    mutableSku.createdAt = new Date(prismaSku.createdAt);
    mutableSku.updatedAt = new Date(prismaSku.updatedAt);

    return sku;
  }

  static toSkuPersistence(
    sku: Sku,
  ): Omit<PrismaSku, 'createdAt' | 'updatedAt'> {
    return {
      id: sku.id,
      productId: sku.productId,
      price: new Prisma.Decimal(sku.price.amount), // Strictly typed Decimal
      compareAtPrice: sku.compareAtPrice
        ? new Prisma.Decimal(sku.compareAtPrice.amount)
        : null,
      attributes: sku.attributes.toPlainObject() as Prisma.JsonObject,
      skuCode: sku.skuCode,
      barcode: sku.barcode || null,
      imageUrl: sku.imageUrl || null,
    };
  }
}
