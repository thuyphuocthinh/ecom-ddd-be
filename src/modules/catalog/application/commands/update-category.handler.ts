import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger, Optional } from '@nestjs/common';
import { UpdateCategoryCommand } from './update-category.command.js';
import { Category, CatalogDomainException } from '../../domain/index.js';
import type {
  ICategoryRepository,
  IProductRepository,
} from '../../domain/index.js';
import {
  CatalogErrorCodes,
  JOB_QUEUE,
  RedisService,
  type IJobQueue,
} from '@/core/index.js';
import { syncCategoryBranchProducts } from './category-search-sync.util.js';

@CommandHandler(UpdateCategoryCommand)
export class UpdateCategoryHandler implements ICommandHandler<UpdateCategoryCommand> {
  private readonly logger = new Logger(UpdateCategoryHandler.name);

  constructor(
    @Inject('ICategoryRepository')
    private readonly categoryRepo: ICategoryRepository,
    @Optional()
    @Inject('IProductRepository')
    private readonly productRepo?: IProductRepository,
    @Optional()
    @Inject(JOB_QUEUE)
    private readonly jobs?: IJobQueue,
    @Optional()
    private readonly redis?: RedisService,
  ) {}

  async execute(command: UpdateCategoryCommand): Promise<Category> {
    this.logger.log(
      `Executing UpdateCategoryCommand for category: ${command.id}`,
    );

    const category = await this.categoryRepo.findById(command.id);
    if (!category) {
      throw new CatalogDomainException(
        CatalogErrorCodes.CATEGORY_NOT_FOUND,
        `Category with ID ${command.id} not found`,
      );
    }

    const previousName = category.name;
    category.updateDetails(command.name, command.isActive);

    await this.categoryRepo.save(category);
    if (category.name !== previousName) {
      await syncCategoryBranchProducts({
        categoryPath: category.path,
        productRepo: this.productRepo,
        jobs: this.jobs,
        redis: this.redis,
        logger: this.logger,
      });
    }
    this.logger.log(
      `Successfully updated category details for ID: ${category.id}`,
    );

    return category;
  }
}
