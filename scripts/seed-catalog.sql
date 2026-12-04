-- Seeds a small catalog: categories, products and SKUs, so the storefront and the stock tests have
-- something to work with. Safe to run again: rows that already exist are left alone.
--
-- Run it against the development database, THEN seed-stock.sql (stock needs the SKUs to exist):
--   docker exec -i ecom_postgres psql -U root -d ecom_db < scripts/seed-catalog.sql
--   docker exec -i ecom_postgres psql -U root -d ecom_db < scripts/seed-stock.sql
--
-- Ids are readable on purpose ("seed_..."), so they are easy to type in tests and curl calls.
-- Prices are in VND. "Product"."searchVector" fills itself, so full-text search works at once.
--
--   Điện tử
--     Điện thoại        : iPhone 15 (2 SKUs), Samsung Galaxy S24 (2 SKUs), AirPods giá sốc (1 SKU, chỉ còn 10)
--     Máy tính xách tay : MacBook Pro 14 (2 SKUs), Dell XPS 13 (1 SKU)
--     (một đồng hồ thông minh DRAFT, khách không được thấy)
--   Thời trang
--     Áo thun           : Áo thun cotton (3 SKUs)
--
-- Names and descriptions are in Vietnamese so searching "điện thoại" or "áo thun" finds them.
--
-- On top of those hand-picked rows, the last part generates 3,000 more products (5% of them DRAFT)
-- with 2 SKUs each, spread over the leaf categories, so lists, search and the stock tests have a few
-- thousand rows to work on. Change 3000 in the last two statements for a different amount.

INSERT INTO "Category" ("id", "parentId", "name", "path", "isActive", "createdAt", "updatedAt")
VALUES
  ('seed_cat_electronics', NULL,                   'Điện tử', '/seed_cat_electronics/',                        true, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_cat_phones',      'seed_cat_electronics', 'Điện thoại', '/seed_cat_electronics/seed_cat_phones/',        true, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_cat_laptops',     'seed_cat_electronics', 'Máy tính xách tay', '/seed_cat_electronics/seed_cat_laptops/',       true, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_cat_fashion',     NULL,                   'Thời trang', '/seed_cat_fashion/',                            true, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_cat_tshirts',     'seed_cat_fashion',     'Áo thun', '/seed_cat_fashion/seed_cat_tshirts/',           true, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Product" ("id", "categoryId", "name", "description", "thumbnail", "status", "version", "createdAt", "updatedAt")
VALUES
  ('seed_prod_iphone15',    'seed_cat_phones',      'iPhone 15',          'Điện thoại thông minh Apple, khung titan, camera 48MP',      NULL,   'PUBLISHED', 1, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_prod_galaxy_s24',  'seed_cat_phones',      'Samsung Galaxy S24', 'Điện thoại thông minh Samsung, màn hình 120Hz sáng rõ',     NULL, 'PUBLISHED', 1, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_prod_airpods',     'seed_cat_phones',      'AirPods giá sốc', 'Tai nghe không dây. Ưu đãi có hạn: chỉ còn 10 chiếc',  NULL,    'PUBLISHED', 1, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_prod_macbook',     'seed_cat_laptops',     'MacBook Pro 14',     'Máy tính xách tay Apple chip M3 cho công việc và giải trí',    NULL,    'PUBLISHED', 1, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_prod_dellxps',     'seed_cat_laptops',     'Dell XPS 13',        'Máy tính xách tay Windows mỏng nhẹ, màn hình 13 inch',         NULL,    'PUBLISHED', 1, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_prod_tshirt',      'seed_cat_tshirts',     'Áo thun cotton',     'Áo thun cổ tròn 100% cotton mềm mại',                NULL,     'PUBLISHED', 1, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_prod_draft_watch', 'seed_cat_electronics', 'Đồng hồ thông minh (bản nháp)','Chưa bán: khách hàng không được thấy sản phẩm này', NULL,                                     'DRAFT',     1, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Sku" ("id", "productId", "price", "attributes", "skuCode", "barcode", "createdAt", "updatedAt")
VALUES
  ('seed_sku_iphone15_256',  'seed_prod_iphone15',    22990000.00, '{"storage": "256GB", "color": "Titan"}',  'IPH15-256-TIT',   '8930000000011', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_iphone15_512',  'seed_prod_iphone15',    28990000.00, '{"storage": "512GB", "color": "Titan"}',  'IPH15-512-TIT',   '8930000000012', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_galaxy_256',    'seed_prod_galaxy_s24',  21990000.00, '{"storage": "256GB", "color": "Black"}',  'S24-256-BLK',     '8930000000021', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_galaxy_512',    'seed_prod_galaxy_s24',  25990000.00, '{"storage": "512GB", "color": "Black"}',  'S24-512-BLK',     '8930000000022', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_flash',         'seed_prod_airpods',      3990000.00, '{"color": "White"}',                      'AIRPODS-FLASH',   '8930000000031', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_macbook_16',    'seed_prod_macbook',     49990000.00, '{"ram": "16GB", "ssd": "512GB"}',          'MBP14-16-512',    '8930000000041', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_macbook_32',    'seed_prod_macbook',     59990000.00, '{"ram": "32GB", "ssd": "1TB"}',            'MBP14-32-1TB',    '8930000000042', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_dellxps',       'seed_prod_dellxps',     32990000.00, '{"ram": "16GB", "ssd": "512GB"}',          'XPS13-16-512',    '8930000000051', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_tshirt_s',      'seed_prod_tshirt',        199000.00, '{"size": "S", "color": "White"}',         'TSHIRT-WHT-S',    '8930000000061', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_tshirt_m',      'seed_prod_tshirt',        199000.00, '{"size": "M", "color": "White"}',         'TSHIRT-WHT-M',    '8930000000062', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_tshirt_l',      'seed_prod_tshirt',        199000.00, '{"size": "L", "color": "White"}',         'TSHIRT-WHT-L',    '8930000000063', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_sku_draft_watch',   'seed_prod_draft_watch',  5990000.00, '{"color": "Black"}',                      'WATCH-DRAFT-BLK', '8930000000071', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("id") DO NOTHING;

-- Extra leaf categories to spread the generated products over.
INSERT INTO "Category" ("id", "parentId", "name", "path", "isActive", "createdAt", "updatedAt")
VALUES
  ('seed_cat_shoes', 'seed_cat_fashion', 'Giày dép', '/seed_cat_fashion/seed_cat_shoes/', true, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_cat_home',  NULL,               'Đời sống', '/seed_cat_home/',                   true, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_cat_books', NULL,               'Sách', '/seed_cat_books/',                  true, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("id") DO NOTHING;

-- 3,000 generated products: ids seed_prod_gen_00001 ... seed_prod_gen_03000.
INSERT INTO "Product" ("id", "categoryId", "name", "description", "thumbnail", "status", "version", "createdAt", "updatedAt")
SELECT 'seed_prod_gen_' || lpad(n::text, 5, '0'),
       (ARRAY['seed_cat_phones','seed_cat_laptops','seed_cat_tshirts','seed_cat_shoes','seed_cat_home','seed_cat_books'])[1 + n % 6],
       (ARRAY['Điện thoại','Máy tính xách tay','Áo thun','Giày thể thao','Đèn bàn','Tiểu thuyết'])[1 + n % 6]
         || ' ' || (ARRAY['Cổ điển','Hiện đại','Nhỏ gọn','Cao cấp','Dùng hằng ngày','Chuyên nghiệp','Bản nhẹ','Siêu bền'])[1 + n % 8]
         || ' #' || n,
       'Sản phẩm số ' || n || ' dùng để thử tải và tìm kiếm',
       NULL || n || '.jpg',
       CASE WHEN n % 20 = 0 THEN 'DRAFT'::"ProductStatus" ELSE 'PUBLISHED'::"ProductStatus" END,
       1, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
FROM generate_series(1, 3000) AS n
ON CONFLICT ("id") DO NOTHING;

-- 2 SKUs per generated product (variant A and B): seed_sku_gen_00001_a ... seed_sku_gen_03000_b.
INSERT INTO "Sku" ("id", "productId", "price", "attributes", "skuCode", "barcode", "createdAt", "updatedAt")
SELECT 'seed_sku_gen_' || lpad(n::text, 5, '0') || '_' || v,
       'seed_prod_gen_' || lpad(n::text, 5, '0'),
       (100 + (n * 7919) % 9900) * 1000 + CASE WHEN v = 'b' THEN 50000 ELSE 0 END,
       jsonb_build_object('variant', upper(v)),
       'GEN-' || lpad(n::text, 5, '0') || '-' || upper(v),
       '894' || lpad(n::text, 6, '0') || CASE WHEN v = 'a' THEN '1' ELSE '2' END,
       (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
FROM generate_series(1, 3000) AS n, (VALUES ('a'), ('b')) AS variants(v)
ON CONFLICT ("id") DO NOTHING;

-- Pictures. The rows above have no picture yet: every seeded product gets a photo from picsum.photos.
-- The product id is the "seed" of the address, so a product always shows the same photo (the photos are
-- random, they do not show what the product is). Needs the internet to load.
-- It runs on every execution, so running the script again also repairs products seeded earlier.
UPDATE "Product" p
SET "thumbnail" = 'https://picsum.photos/seed/' || p."id" || '/600/600'
WHERE p."id" LIKE 'seed_prod_%';

-- Names & Slugs. Products and categories get Vietnamese names and SEO-friendly slugs.
UPDATE "Category" c SET "name" = v.name, "slug" = v.slug
FROM (VALUES
  ('seed_cat_electronics', 'Điện tử', 'dien-tu'),
  ('seed_cat_phones', 'Điện thoại', 'dien-thoai'),
  ('seed_cat_laptops', 'Máy tính xách tay', 'may-tinh-xach-tay'),
  ('seed_cat_fashion', 'Thời trang', 'thoi-trang'),
  ('seed_cat_tshirts', 'Áo thun', 'ao-thun'),
  ('seed_cat_shoes', 'Giày dép', 'giay-dep'),
  ('seed_cat_home', 'Đời sống', 'doi-song'),
  ('seed_cat_books', 'Sách', 'sach')
) AS v(id, name, slug)
WHERE c."id" = v.id;

UPDATE "Product" p SET "name" = v.name, "description" = v.description, "slug" = v.slug
FROM (VALUES
  ('seed_prod_iphone15',    'iPhone 15',          'Điện thoại thông minh Apple, khung titan, camera 48MP', 'dien-thoai-iphone-15'),
  ('seed_prod_galaxy_s24',  'Samsung Galaxy S24', 'Điện thoại thông minh Samsung, màn hình 120Hz sáng rõ', 'dien-thoai-samsung-galaxy-s24'),
  ('seed_prod_airpods',     'AirPods giá sốc',    'Tai nghe không dây. Ưu đãi có hạn: chỉ còn 10 chiếc', 'tai-nghe-airpods-gia-soc'),
  ('seed_prod_macbook',     'MacBook Pro 14',     'Máy tính xách tay Apple chip M3 cho công việc và giải trí', 'laptop-macbook-pro-14'),
  ('seed_prod_dellxps',     'Dell XPS 13',        'Máy tính xách tay Windows mỏng nhẹ, màn hình 13 inch', 'laptop-dell-xps-13'),
  ('seed_prod_tshirt',      'Áo thun cotton',     'Áo thun cổ tròn 100% cotton mềm mại', 'ao-thun-cotton-co-tron'),
  ('seed_prod_draft_watch', 'Đồng hồ thông minh (bản nháp)', 'Chưa bán: khách hàng không được thấy sản phẩm này', 'dong-ho-thong-minh-nhap')
) AS v(id, name, description, slug)
WHERE p."id" = v.id;

UPDATE "Product" p
SET "name" = (ARRAY['Điện thoại','Máy tính xách tay','Áo thun','Giày thể thao','Đèn bàn','Tiểu thuyết'])[1 + g.n % 6]
             || ' ' || (ARRAY['Cổ điển','Hiện đại','Nhỏ gọn','Cao cấp','Dùng hằng ngày','Chuyên nghiệp','Bản nhẹ','Siêu bền'])[1 + g.n % 8]
             || ' #' || g.n,
    "description" = 'Sản phẩm số ' || g.n || ' dùng để thử tải và tìm kiếm',
    "slug" = 'san-pham-' || lpad(g.n::text, 5, '0')
FROM (SELECT "id", substring("id" from 'seed_prod_gen_0*([0-9]+)$')::int AS n FROM "Product" WHERE "id" LIKE 'seed_prod_gen_%') g
WHERE p."id" = g."id";

-- Backfill minPrice cho toàn bộ sản phẩm seed (tránh NULL làm sai sort và filter giá)
UPDATE "Product" p
SET "minPrice" = (
  SELECT min(s."price")
  FROM "Sku" s
  WHERE s."productId" = p."id"
)
WHERE p."id" LIKE 'seed_prod_%';
