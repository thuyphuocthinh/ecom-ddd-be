-- Đảm bảo extension và hàm immutable_unaccent tồn tại (idempotent)
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE OR REPLACE FUNCTION public.immutable_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
STRICT
AS $$
  SELECT public.unaccent('public.unaccent', $1);
$$;

-- Rebuild generated column Product.searchVector có bỏ dấu tiếng Việt
DROP INDEX IF EXISTS "Product_searchVector_idx";
ALTER TABLE "Product" DROP COLUMN IF EXISTS "searchVector";

ALTER TABLE "Product"
  ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS (
    to_tsvector(
      'simple'::regconfig,
      public.immutable_unaccent(
        ((COALESCE("name", ''::character varying))::text || ' '::text) ||
        COALESCE("description", ''::text)
      )
    )
  ) STORED;

CREATE INDEX "Product_searchVector_idx"
  ON "Product" USING GIN ("searchVector");

-- Khôi phục index phục vụ sort price_desc NULLS LAST không phải sort in RAM
CREATE INDEX IF NOT EXISTS "Product_status_minPrice_desc_id_idx"
  ON "Product"("status", "minPrice" DESC NULLS LAST, "id" DESC);

-- Backfill minPrice nếu DB còn sản phẩm thiếu minPrice
UPDATE "Product" p
SET "minPrice" = (
  SELECT min(s."price")
  FROM "Sku" s
  WHERE s."productId" = p."id"
)
WHERE p."minPrice" IS NULL;
