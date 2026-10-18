import 'dotenv/config';
import { Redis } from 'ioredis';
import { RedisService } from '../../src/core/infrastructure/redis/redis.service.js';
import { TieredCacheService } from '../../src/core/infrastructure/redis/tiered-cache.service.js';

async function runBenchmark() {
  console.log('--- 🚀 BENCHMARK: L1 In-Memory LRU vs L2 Redis Cache ---');

  const redisService = new RedisService();
  const tieredCache = new TieredCacheService(redisService);

  const testKey = 'benchmark:sku:iphone15';
  const testPayload = {
    skuId: 'sku_flash_iphone',
    productId: 'prod_flash_iphone',
    name: 'Flash Sale iPhone 15 Pro Max',
    price: 1000,
    attributes: { color: 'Titanium', storage: '256GB' },
  };

  // Seed into both L1 and L2
  await tieredCache.set(testKey, testPayload, {
    l1TtlMs: 60000,
    l2TtlSec: 300,
  });

  const ITERATIONS = 10000;

  // 1. Measure L1 In-Memory Cache Reads (10,000 iterations)
  console.log(
    `\n[Test 1] Executing ${ITERATIONS.toLocaleString()} reads from L1 In-Memory (Node.js RAM)...`,
  );
  const startL1 = performance.now();
  for (let i = 0; i < ITERATIONS; i++) {
    await tieredCache.get(testKey);
  }
  const endL1 = performance.now();
  const totalL1Time = endL1 - startL1;
  const avgL1TimeMs = totalL1Time / ITERATIONS;
  const l1Rps = Math.round((ITERATIONS / totalL1Time) * 1000);

  console.log(`✓ L1 Total Time: ${totalL1Time.toFixed(2)}ms`);
  console.log(
    `✓ L1 Average Latency: ${(avgL1TimeMs * 1000).toFixed(2)} µs (${avgL1TimeMs.toFixed(4)} ms)`,
  );
  console.log(`✓ L1 Throughput: ${l1Rps.toLocaleString()} reads/second`);

  // 2. Measure L2 Redis Cache Reads (1,000 iterations over network socket)
  const L2_ITERATIONS = 1000;
  console.log(
    `\n[Test 2] Executing ${L2_ITERATIONS.toLocaleString()} reads from L2 Redis Server...`,
  );
  // Clear L1 to force L2 hits on every read
  const startL2 = performance.now();
  for (let i = 0; i < L2_ITERATIONS; i++) {
    tieredCache.clearL1(); // force L2 fetch
    await tieredCache.get(testKey);
  }
  const endL2 = performance.now();
  const totalL2Time = endL2 - startL2;
  const avgL2TimeMs = totalL2Time / L2_ITERATIONS;
  const l2Rps = Math.round((L2_ITERATIONS / totalL2Time) * 1000);

  console.log(`✓ L2 Total Time: ${totalL2Time.toFixed(2)}ms`);
  console.log(`✓ L2 Average Latency: ${avgL2TimeMs.toFixed(3)} ms`);
  console.log(`✓ L2 Throughput: ${l2Rps.toLocaleString()} reads/second`);

  // 3. Comparison
  const speedup = (avgL2TimeMs / avgL1TimeMs).toFixed(1);
  console.log('\n======================================================');
  console.log(
    `⚡ KẾT QUẢ: L1 In-Memory NHANH HƠN L2 Redis GẤP ${speedup} LẦN!`,
  );
  console.log(`   - L1: ${(avgL1TimeMs * 1000).toFixed(2)} micro-giây/lần`);
  console.log(
    `   - L2: ${(avgL2TimeMs * 1000).toFixed(2)} micro-giây/lần (${avgL2TimeMs.toFixed(2)} ms)`,
  );
  console.log('======================================================\n');

  await redisService.onModuleDestroy?.();
  process.exit(0);
}

runBenchmark().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});
