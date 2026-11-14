import { Product, Sku } from '../../domain/index.js';
import {
  ProductResponseDto,
  SkuResponseDto,
} from '../dtos/product-response.dto.js';

export class ProductMapper {
  /** A product as the admin sees it: no stock flags (they belong to the storefront). */
  static toResponse(entity: Product): ProductResponseDto {
    const props = entity.getProps();
    const slug = entity.slug;
    const metaTitle = props.name ? `${props.name} | Ecom Store` : null;
    const metaDescription =
      props.description ||
      (props.name
        ? `Mua ${props.name} chính hãng, giá tốt tại Ecom Store.`
        : null);
    const ogImage = props.thumbnail || null;
    const canonicalUrl = slug ? `/products/${slug}` : `/products/${entity.id}`;

    return {
      id: entity.id,
      categoryId: props.categoryId,
      categoryName: props.categoryName ?? null,
      name: props.name,
      slug,
      metaTitle,
      metaDescription,
      ogImage,
      canonicalUrl,
      description: props.description,
      thumbnail: props.thumbnail,
      images: props.images || [],
      status: props.status,
      skus: props.skus.map((sku: Sku) => {
        const skuProps = sku.getProps();
        return {
          id: sku.id,
          skuCode: skuProps.skuCode,
          price: skuProps.price.amount,
          compareAtPrice: sku.compareAtPrice?.amount ?? null,
          discountPercent: sku.discountPercent,
          imageUrl: skuProps.imageUrl ?? null,
          attributes: skuProps.attributes.toPlainObject(),
        } as SkuResponseDto;
      }),
      minPrice: entity.minPrice,
      onSale: entity.onSale,
      discountPercent: entity.discountPercent,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  /**
   * A product as the storefront sees it: the same, with whether each SKU is in stock, and whether
   * the product is (when any SKU is).
   */
  static toPublicResponse(
    entity: Product,
    inStockSkuIds: ReadonlySet<string>,
  ): ProductResponseDto {
    const response = ProductMapper.toResponse(entity);
    const skus = response.skus.map((sku) => ({
      ...sku,
      inStock: inStockSkuIds.has(sku.id),
    }));
    return {
      ...response,
      skus,
      inStock: skus.some((sku) => sku.inStock),
    };
  }
}
