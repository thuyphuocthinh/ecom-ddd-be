import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { UpdateProductCommand } from './update-product.command.js';
import { Product, CatalogDomainException } from '../../domain/index.js';
import type {
  IProductRepository,
  ICategoryRepository,
} from '../../domain/index.js';
import { CatalogErrorCodes } from '@/core/index.js';

@CommandHandler(UpdateProductCommand)
export class UpdateProductHandler implements ICommandHandler<UpdateProductCommand> {
  private readonly logger = new Logger(UpdateProductHandler.name);

  constructor(
    @Inject('IProductRepository')
    private readonly productRepo: IProductRepository,
    @Inject('ICategoryRepository')
    private readonly categoryRepo: ICategoryRepository,
  ) {}

  async execute(command: UpdateProductCommand): Promise<Product> {
    this.logger.log(
      `Executing UpdateProductCommand for product: ${command.id}`,
    );

    const product = await this.productRepo.findById(command.id);
    if (!product) {
      throw new CatalogDomainException(
        CatalogErrorCodes.PRODUCT_NOT_FOUND,
        `Product with ID ${command.id} not found`,
      );
    }

    if (command.categoryId && command.categoryId !== product.categoryId) {
      const category = await this.categoryRepo.findById(command.categoryId);
      if (!category) {
        throw new CatalogDomainException(
          CatalogErrorCodes.CATEGORY_NOT_FOUND,
          `Category with ID ${command.categoryId} not found`,
        );
      }
      product.changeCategory(command.categoryId, category.name);
    }

    product.updateDetails(
      command.name,
      command.description,
      command.thumbnail,
      undefined,
      command.images,
    );

    await this.productRepo.save(product);
    this.logger.log(
      `Successfully updated product details for ID: ${product.id}`,
    );

    return product;
  }
}
