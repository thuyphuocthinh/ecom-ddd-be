import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Client } from '@elastic/elasticsearch';
import dotenv from 'dotenv';

dotenv.config();

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://root:rootpassword@localhost:5432/ecom_db?schema=public';
const ELASTICSEARCH_NODE =
  process.env.ELASTICSEARCH_NODE || 'http://127.0.0.1:9200';
const ELASTICSEARCH_PRODUCT_INDEX =
  process.env.ELASTICSEARCH_PRODUCT_INDEX || 'products';

const PRODUCT_INDEX_MAPPING = {
  settings: {
    number_of_shards: 1,
    number_of_replicas: 0,
    analysis: {
      filter: {
        edge_ngram_filter: {
          type: 'edge_ngram',
          min_gram: 2,
          max_gram: 15,
        },
      },
      analyzer: {
        vietnamese_search_analyzer: {
          type: 'custom',
          tokenizer: 'standard',
          filter: ['lowercase', 'asciifolding'],
        },
        autocomplete_index_analyzer: {
          type: 'custom',
          tokenizer: 'standard',
          filter: ['lowercase', 'asciifolding', 'edge_ngram_filter'],
        },
      },
    },
  },
  mappings: {
    properties: {
      id: { type: 'keyword' },
      name: {
        type: 'text',
        analyzer: 'vietnamese_search_analyzer',
        fields: {
          edge_ngram: {
            type: 'text',
            analyzer: 'autocomplete_index_analyzer',
            search_analyzer: 'vietnamese_search_analyzer',
          },
          raw: { type: 'keyword' },
        },
      },
      description: {
        type: 'text',
        analyzer: 'vietnamese_search_analyzer',
      },
      slug: { type: 'keyword' },
      thumbnail: { type: 'keyword', index: false },
      status: { type: 'keyword' },
      categoryId: { type: 'keyword' },
      categoryPath: { type: 'keyword' },
      categoryName: {
        type: 'text',
        analyzer: 'vietnamese_search_analyzer',
        fields: { keyword: { type: 'keyword' } },
      },
      minPrice: { type: 'double' },
      skuPrices: { type: 'double' },
      inStock: { type: 'boolean' },
      onSale: { type: 'boolean' },
      ratingAvg: { type: 'double' },
      reviewCount: { type: 'integer' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
};

async function main() {
  console.log(`[Reindex] Connecting to Elasticsearch at ${ELASTICSEARCH_NODE}...`);
  const esClient = new Client({
    node: ELASTICSEARCH_NODE,
    headers: {
      accept: 'application/vnd.elasticsearch+json; compatible-with=8',
      'content-type': 'application/vnd.elasticsearch+json; compatible-with=8',
    },
  });

  try {
    await esClient.ping();
    console.log('[Reindex] Connected to Elasticsearch successfully.');
  } catch (err) {
    console.error(`[Reindex] ERROR: Cannot connect to Elasticsearch at ${ELASTICSEARCH_NODE}: ${err.message}`);
    process.exit(1);
  }

  // Recreate index to remove any orphan documents from past tests or resets
  const indexExists = await esClient.indices.exists({ index: ELASTICSEARCH_PRODUCT_INDEX });
  if (indexExists) {
    console.log(`[Reindex] Deleting existing index '${ELASTICSEARCH_PRODUCT_INDEX}' to prevent orphan documents...`);
    await esClient.indices.delete({ index: ELASTICSEARCH_PRODUCT_INDEX });
  }
  console.log(`[Reindex] Creating index '${ELASTICSEARCH_PRODUCT_INDEX}' with Vietnamese analyzers...`);
  await esClient.indices.create({
    index: ELASTICSEARCH_PRODUCT_INDEX,
    settings: PRODUCT_INDEX_MAPPING.settings,
    mappings: PRODUCT_INDEX_MAPPING.mappings,
  });
  console.log(`[Reindex] Index '${ELASTICSEARCH_PRODUCT_INDEX}' created successfully.`);

  console.log('[Reindex] Connecting to PostgreSQL...');
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    await prisma.$connect();
    console.log('[Reindex] Connected to PostgreSQL. Querying published products...');

    const products = await prisma.product.findMany({
      where: { status: 'PUBLISHED' },
      include: {
        category: true,
        skus: {
          include: {
            stock: true,
          },
        },
      },
    });

    console.log(`[Reindex] Found ${products.length} published products in database.`);

    if (products.length === 0) {
      console.log('[Reindex] No published products to index.');
      return;
    }

    const batchSize = 100;
    let indexedCount = 0;

    for (let i = 0; i < products.length; i += batchSize) {
      const chunk = products.slice(i, i + batchSize);
      const operations = chunk.flatMap((product) => {
        const inStock = product.skus.some(
          (sku) => (sku.stock?.onHand ?? 0) > 0,
        );
        const onSale = product.skus.some((sku) => sku.compareAtPrice !== null);
        const skuPrices = product.skus
          .map((sku) =>
            sku.price !== undefined && sku.price !== null ? Number(sku.price) : NaN,
          )
          .filter((price) => Number.isFinite(price));
        const minPrice =
          product.minPrice !== null
            ? Number(product.minPrice)
            : skuPrices.length > 0
              ? Math.min(...skuPrices)
              : null;

        const doc = {
          id: product.id,
          name: product.name,
          description: product.description,
          slug: product.slug,
          thumbnail: product.thumbnail,
          status: product.status,
          categoryId: product.categoryId,
          categoryPath: product.category.path,
          categoryName: product.category.name,
          minPrice,
          skuPrices,
          inStock,
          onSale,
          ratingAvg: Number(product.ratingAvg ?? 0),
          reviewCount: Number(product.reviewCount ?? 0),
          createdAt: product.createdAt.toISOString(),
          updatedAt: product.updatedAt.toISOString(),
        };

        return [
          { index: { _index: ELASTICSEARCH_PRODUCT_INDEX, _id: product.id } },
          doc,
        ];
      });

      const bulkResponse = await esClient.bulk({ refresh: true, operations });
      if (bulkResponse.errors) {
        console.error('[Reindex] Warning: some documents had errors during bulk indexing.');
      } else {
        indexedCount += chunk.length;
        console.log(`[Reindex] Indexed ${indexedCount}/${products.length} products...`);
      }
    }

    console.log(`[Reindex] Successfully finished! Total products indexed: ${indexedCount}.`);
  } catch (err) {
    console.error(`[Reindex] Error during execution: ${err.message}`, err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main();
