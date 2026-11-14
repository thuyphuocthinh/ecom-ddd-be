import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { UpdateSkuImageCommand } from './update-sku-image.command.js';
import { Product, CatalogDomainException } from '../../domain/index.js';
import type { IProductRepository } from '../../domain/index.js';
import { CatalogErrorCodes } from '@/core/index.js';

@CommandHandler(UpdateSkuImageCommand)
export class UpdateSkuImageHandler implements ICommandHandler<UpdateSkuImageCommand> {
  private readonly logger = new Logger(UpdateSkuImageHandler.name);

  constructor(
    @Inject('IProductRepository')
    private readonly productRepo: IProductRepository,
  ) {}

  async execute(command: UpdateSkuImageCommand): Promise<Product> {
    this.logger.log(
      `Executing UpdateSkuImageCommand for product: ${command.productId}, sku: ${command.skuId}`,
    );

    const product = await this.productRepo.findById(command.productId);
    if (!product) {
      throw new CatalogDomainException(
        CatalogErrorCodes.PRODUCT_NOT_FOUND,
        `Product with ID ${command.productId} not found`,
      );
    }

    product.updateSkuImage(command.skuId, command.imageUrl);

    await this.productRepo.save(product);
    this.logger.log(
      `Successfully updated SKU image for ID: ${command.skuId} in Product: ${product.id}`,
    );

    return product;
  }
}
