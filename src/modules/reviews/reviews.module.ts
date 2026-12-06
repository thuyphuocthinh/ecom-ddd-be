import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import {
  CreateReviewHandler,
  GetOrderReviewStatusHandler,
  GetProductReviewsHandler,
} from './application/index.js';
import { REVIEW_REPOSITORY } from './domain/index.js';
import { PrismaReviewRepository } from './infrastructure/index.js';
import {
  ProductReviewsController,
  ReviewsController,
} from './presentation/index.js';

@Module({
  imports: [CqrsModule],
  controllers: [ReviewsController, ProductReviewsController],
  providers: [
    {
      provide: REVIEW_REPOSITORY,
      useClass: PrismaReviewRepository,
    },
    CreateReviewHandler,
    GetProductReviewsHandler,
    GetOrderReviewStatusHandler,
  ],
})
export class ReviewsModule {}
