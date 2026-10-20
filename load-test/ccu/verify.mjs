// Checks that the DATABASE is still right after a write test, because a test that is fast but sells the same
// unit twice has proved nothing. It also sets the stock of the flash-sale product before a flash run.
//
//   node load-test/ccu/verify.mjs flash-reset 50           stock of the flash product = 50 (release old holds, make Redis forget the number)
//   node load-test/ccu/verify.mjs flash-check 50 [RUN_ID]  after a flash run: orders <= stock? stock not negative? (RUN_ID = the run's id, see the report file name)
//   node load-test/ccu/verify.mjs after-run [MINUTES]      after any run: duplicate orders? negative stock? did the outbox drain? how late was it?
//
// Like prepare.mjs, it refuses to touch ecom_db: the load tests belong on a COPY (see ../README.md).
import { spawnSync } from "node:child_process";

const database = process.env.LOAD_DB ?? "ecom_load";
const container = process.env.PG_CONTAINER ?? "ecom_postgres";
const redisContainer = process.env.REDIS_CONTAINER ?? "ecom_redis";
const redisDb = process.env.REDIS_DB ?? "0";
const flashSku = process.env.FLASH_SKU ?? "seed_sku_flash";

if (!process.env.FORCE && (database === "ecom_db" || !/^[a-z0-9_]+$/.test(database))) {
  console.error(`Refusing to work on "${database}". Use a copy: LOAD_DB=ecom_load (or FORCE=1)`);
  process.exit(1);
}
if (!/^[A-Za-z0-9_-]+$/.test(flashSku)) {
  console.error("FLASH_SKU may only have letters, digits, - and _");
  process.exit(1);
}

function psql(sql) {
  const run = spawnSync("docker", ["exec", "-i", container, "psql", "-U", "root", "-d", database, "-v", "ON_ERROR_STOP=1", "-tA", "-F", "|"], { input: sql, encoding: "utf8" });
  if (run.status !== 0) {
    console.error(run.stderr || run.stdout);
    process.exit(1);
  }
  return run.stdout.trim();
}
const one = (sql) => psql(sql).split(/\r?\n/).pop();
const number = (sql) => Number(one(sql) || 0);

const [command, first, second] = process.argv.slice(2);
let failed = false;
const verdict = (ok, text) => {
  console.log(`${ok ? "OK    " : "FAILED"}  ${text}`);
  if (!ok) failed = true;
};

if (command === "flash-reset") {
  const stock = Number(first);
  if (!Number.isInteger(stock) || stock < 1) {
    console.error("Usage: verify.mjs flash-reset <stock, a whole number from 1>");
    process.exit(1);
  }
  // Stock that was already looked at lives in Redis too: set the table, free the old holds, and let Redis forget
  psql(`
    UPDATE "SkuStock" SET "onHand" = ${stock}, "updatedAt" = now() WHERE "skuId" = '${flashSku}';
    UPDATE "Reservation" SET status = 'RELEASED', "updatedAt" = now() WHERE "skuId" = '${flashSku}' AND status = 'RESERVED';
  `);
  const redis = spawnSync("docker", ["exec", redisContainer, "redis-cli", "-n", redisDb, "DEL", `ecom:v1:inventory:v1:available:${flashSku}`], { encoding: "utf8" });
  console.log(`${flashSku}: stock set to ${stock}, old holds released, Redis (db ${redisDb}) forgot its number (${redis.stdout.trim()} key removed)`);
} else if (command === "flash-check") {
  const stock = Number(first);
  if (!Number.isInteger(stock) || stock < 1) {
    console.error("Usage: verify.mjs flash-check <stock before the run> [RUN_ID]");
    process.exit(1);
  }
  if (second !== undefined && !/^[A-Za-z0-9_-]+$/.test(second)) {
    console.error("RUN_ID may only have letters, digits, - and _");
    process.exit(1);
  }
  const prefix = `ccuflash-${second ? `${second}-` : ""}`;
  const orders = number(`SELECT count(*) FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o.id WHERE i."skuId" = '${flashSku}' AND o."idempotencyKey" LIKE '${prefix}%'`);
  const alive = number(`SELECT count(*) FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o.id WHERE i."skuId" = '${flashSku}' AND o."idempotencyKey" LIKE '${prefix}%' AND o.status NOT IN ('CANCELLED','EXPIRED')`);
  const units = number(`SELECT coalesce(sum(i.quantity), 0) FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o.id WHERE i."skuId" = '${flashSku}' AND o."idempotencyKey" LIKE '${prefix}%' AND o.status NOT IN ('CANCELLED','EXPIRED')`);
  // The holds of THIS run's orders: RESERVED units are still counted inside onHand, CONFIRMED units already left it
  const mine = `FROM "Reservation" r JOIN "Order" o ON o.id = r."orderId" WHERE r."skuId" = '${flashSku}' AND o."idempotencyKey" LIKE '${prefix}%'`;
  const reserved = number(`SELECT coalesce(sum(r.qty), 0) ${mine} AND r.status = 'RESERVED'`);
  const confirmed = number(`SELECT coalesce(sum(r.qty), 0) ${mine} AND r.status = 'CONFIRMED'`);
  const onHand = number(`SELECT "onHand" FROM "SkuStock" WHERE "skuId" = '${flashSku}'`);
  const duplicates = number(`SELECT count(*) FROM (SELECT "userId", "idempotencyKey" FROM "Order" WHERE "idempotencyKey" LIKE '${prefix}%' GROUP BY 1, 2 HAVING count(*) > 1) t`);
  console.log(`flash product ${flashSku}: stock before=${stock}  orders=${orders}  alive orders=${alive}  units in alive orders=${units}  units reserved=${reserved}  units confirmed=${confirmed}  onHand now=${onHand}`);
  verdict(units <= stock, `not oversold: ${units} units sold, ${stock} in stock`);
  verdict(reserved + confirmed <= stock, `holds do not exceed the stock: ${reserved} reserved + ${confirmed} confirmed, ${stock} in stock`);
  verdict(onHand === stock - confirmed, `stock adds up: ${stock} before - ${confirmed} confirmed = ${stock - confirmed}, onHand is ${onHand} (a mismatch means a unit left twice or not at all)`);
  verdict(onHand >= 0, `stock is not negative (${onHand})`);
  verdict(duplicates === 0, `no key made two orders (${duplicates} found)`);
  verdict(alive === 0 || units >= Math.min(stock, alive), `nothing sold below what the stock allows: ${units} sold of ${stock} (if people were told "sold out" while units were free, look at the holds)`);
} else if (command === "after-run") {
  const minutes = Number(first ?? 60);
  if (!Number.isFinite(minutes) || minutes <= 0) {
    console.error("Usage: verify.mjs after-run [minutes the run lasted, default 60]");
    process.exit(1);
  }
  const since = `now() - interval '${Math.ceil(minutes)} minutes'`;
  console.log(`orders of the last ${minutes} minutes made by the tests, by status:`);
  console.log(psql(`SELECT status, count(*) FROM "Order" WHERE ("idempotencyKey" LIKE 'ccu-%' OR "idempotencyKey" LIKE 'ccuflash-%') AND "createdAt" > ${since} GROUP BY status ORDER BY status`) || "(none)");

  verdict(number(`SELECT count(*) FROM (SELECT "userId", "idempotencyKey" FROM "Order" GROUP BY 1, 2 HAVING count(*) > 1) t`) === 0, "no (user, key) pair made two orders");
  verdict(number(`SELECT count(*) FROM "SkuStock" WHERE "onHand" < 0`) === 0, "no SKU has negative stock");
  // units held by RESERVED holds can never be more than the units in the warehouse
  verdict(
    number(`SELECT count(*) FROM (SELECT r."skuId" FROM "Reservation" r JOIN "SkuStock" s ON s."skuId" = r."skuId" WHERE r.status = 'RESERVED' GROUP BY r."skuId", s."onHand" HAVING sum(r.qty) > s."onHand") t`) === 0,
    "no SKU has more units held than on hand",
  );

  // The outbox is written in the same transaction as the order and published after: it must drain
  let backlog = number(`SELECT count(*) FROM "OutboxEvent" WHERE "publishedAt" IS NULL`);
  const waitUntil = Date.now() + 120_000;
  while (backlog > 0 && Date.now() < waitUntil) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    backlog = number(`SELECT count(*) FROM "OutboxEvent" WHERE "publishedAt" IS NULL`);
  }
  verdict(backlog === 0, `outbox drained (${backlog} events still waiting after up to 2 minutes)`);
  const lag = psql(`SELECT round(coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM "publishedAt" - "createdAt")), 0)::numeric, 2),
                           round(coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM "publishedAt" - "createdAt")), 0)::numeric, 2),
                           round(coalesce(max(extract(epoch FROM "publishedAt" - "createdAt")), 0)::numeric, 2),
                           count(*)
                    FROM "OutboxEvent" WHERE "publishedAt" IS NOT NULL AND "createdAt" > ${since}`).split("|");
  console.log(`outbox delay between the order and the publishing, in seconds: median ${lag[0]}, p95 ${lag[1]}, max ${lag[2]} (${lag[3]} events)`);
} else {
  console.error("Usage: verify.mjs flash-reset <stock> | flash-check <stock> [RUN_ID] | after-run [minutes]");
  process.exit(1);
}
process.exit(failed ? 2 : 0);
