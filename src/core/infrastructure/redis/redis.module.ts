import { Global, Module } from '@nestjs/common';
import { RedisService } from './redis.service.js';
import { TieredCacheService } from './tiered-cache.service.js';

@Global()
@Module({
  providers: [RedisService, TieredCacheService],
  exports: [RedisService, TieredCacheService],
})
export class RedisModule {}
