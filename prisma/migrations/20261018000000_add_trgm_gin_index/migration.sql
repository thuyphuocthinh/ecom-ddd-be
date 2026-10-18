CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS "idx_products_name_trgm" ON "Product" USING gin ("name" gin_trgm_ops);
