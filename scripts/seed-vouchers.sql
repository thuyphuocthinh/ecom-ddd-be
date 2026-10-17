-- Puts two discount codes in the database so vouchers can be tried.
-- Safe to run again: a code that already exists is left alone.
--
-- Run it against the development database:
--   docker exec -i ecom_postgres psql -U root -d ecom_db < scripts/seed-vouchers.sql
--
--   * GIAM50K  take 50.000 off an order of at least 200.000; 100 uses in all, 1 per person
--              (the "first 100 people" code that many buyers fight over)
--   * SALE10   take 10% off, at most 100.000, no minimum; 1000 uses in all, 3 per person
--
-- Both run for one year from now. To add or change a code, edit this file or write the SQL by hand:
--   * the limits ("totalLimit", "perUserLimit"), the dates, "active" and the amounts are read from
--     this table every time, so a change takes effect at once and Redis does not need to know;
--   * switch a code off with: UPDATE "Voucher" SET "active" = false WHERE "code" = 'GIAM50K';
--   * never DELETE a code that was used (the database refuses): switch it off instead.
--
-- How many uses are taken is counted from the orders that carry the code, and Redis keeps a fast copy
-- of those counts. Only if you want Redis to forget the counts of a code (for example after deleting
-- orders by hand to clean test data), make it rebuild them from the orders:
--   docker exec ecom_redis sh -c "redis-cli --scan --pattern 'ecom:v1:voucher:v1:used:<voucherId>*' | xargs -r redis-cli DEL"
INSERT INTO "Voucher"
  ("id", "code", "name", "type", "value", "maxDiscount", "minOrderValue",
   "totalLimit", "perUserLimit", "startsAt", "endsAt", "active", "createdAt", "updatedAt")
VALUES
  ('seed_voucher_giam50k', 'GIAM50K', 'Giảm 50 nghìn cho 100 người đầu tiên', 'FIXED_AMOUNT', 50000, NULL, 200000,
   100, 1, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC') + interval '1 year', true,
   (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  ('seed_voucher_sale10', 'SALE10', 'Giảm 10% tối đa 100 nghìn', 'PERCENTAGE', 10, 100000, 0,
   1000, 3, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC') + interval '1 year', true,
   (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'))
ON CONFLICT DO NOTHING;
