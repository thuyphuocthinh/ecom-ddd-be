// Breakpoint test: raise the load step by step through Nginx until the system breaks, and say at which step.
//
// Run it against a COPY of the database (load-test/README.md), with Nginx, 4 backends, PgBouncer and Redis up.
// It reuses load-test/users.json (node load-test/prepare.mjs, USERS=2500), so every signed-in request comes from
// a different user and stays under the API's own limits (60 reads and 10 order writes a minute per user).
//
//   k6 run test/load/breakpoint-stress-test.js
//   k6 run -e STEPS=200,500,1000 -e HOLD=30 test/load/breakpoint-stress-test.js      (a shorter try)
//
// Two crowds at the same time:
//   reads   guests on the catalog (home, search, category, price sort, product page, facets). The busy crowd.
//   buyers  signed-in users: add to cart, then place a cash-on-delivery order. About 3% of the read rate,
//           at most BUYER_CAP orders a second, so the 2,500 users are never over their 10 orders a minute.
//
// "Failed" means a 5xx or no answer at all. 409 (sold out) is an expected answer, and 429 is counted apart:
// a 429 means the test is too fast for its user pool, not that the system broke.
import http from "k6/http";
import exec from "k6/execution";
import { check } from "k6";
import { SharedArray } from "k6/data";
import { Counter } from "k6/metrics";

const BASE = __ENV.BASE || "http://localhost/api/v1";
const STEPS = (__ENV.STEPS || "200,500,1000,1500,2000,3000,4000").split(",").map(Number); // reads per second
const HOLD = Number(__ENV.HOLD || 45); // seconds at each step
const RAMP = 10; // seconds to climb to the next step
const BUYER_SHARE = 0.03;
const BUYER_CAP = Number(__ENV.BUYER_CAP || 60);
const RUN = __ENV.RUN_ID || String(Date.now());

const users = new SharedArray("users", () => JSON.parse(open("../../load-test/users.json")));

const expected = http.expectedStatuses({ min: 200, max: 299 }, 409);
http.setResponseCallback(expected);

const stages = (rate) => {
  const out = [];
  STEPS.forEach((target) => {
    out.push({ duration: `${RAMP}s`, target: rate(target) });
    out.push({ duration: `${HOLD}s`, target: rate(target) });
  });
  out.push({ duration: "10s", target: 0 });
  return out;
};

export const options = {
  scenarios: {
    reads: {
      executor: "ramping-arrival-rate",
      startRate: 50,
      timeUnit: "1s",
      preAllocatedVUs: 400,
      maxVUs: 6000,
      stages: stages((target) => target),
      exec: "reads",
    },
    buyers: {
      executor: "ramping-arrival-rate",
      startRate: 2,
      timeUnit: "1s",
      preAllocatedVUs: 100,
      maxVUs: 1500,
      stages: stages((target) => Math.min(BUYER_CAP, Math.max(2, Math.round(target * BUYER_SHARE)))),
      exec: "buyer",
    },
  },
  thresholds: {
    // Stop the test when more than 5 in 100 requests fail (a 5xx or no answer), judged after the first 30 s
    http_req_failed: [{ threshold: "rate<0.05", abortOnFail: true, delayAbortEval: "30s" }],
    // Not a limit: it makes k6 keep one line per step in the report
    ...Object.fromEntries(STEPS.flatMap((_, index) => [
      [`http_req_duration{step:${index + 1}}`, ["max>=0"]],
      [`http_req_failed{step:${index + 1}}`, ["rate>=0"]],
    ])),
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

const rateLimited = new Counter("rate_limited");
const ordersPlaced = new Counter("orders_placed");
const ordersSoldOut = new Counter("orders_sold_out");

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (low, high) => low + Math.floor(Math.random() * (high - low + 1));

// Which step of the climb the test is in now (1 = the first rate in STEPS), so every request is tagged with it
const stepNow = () => {
  const elapsed = exec.instance.currentTestRunDuration / 1000;
  return Math.min(STEPS.length, Math.floor(elapsed / (RAMP + HOLD)) + 1);
};

export function setup() {
  const products = [];
  for (let page = 1; page <= 6; page++) {
    const res = http.get(`${BASE}/catalog/products?limit=50&page=${page}`, { tags: { name: "setup", step: "0" } });
    for (const product of (res.json() || {}).data || []) {
      const sku = (product.skus || []).find((item) => item.inStock);
      if (sku) products.push({ id: product.id, skuId: sku.id });
    }
  }
  if (products.length < 20) throw new Error("The catalog is almost empty");
  return { products };
}

const SEARCHES = ["điện thoại", "máy tính", "áo thun", "giày", "đèn bàn", "tiểu thuyết", "iphone", "cotton", "ao", "quan", "laptop", "giay"];
const LEAF_CATEGORIES = ["seed_cat_phones", "seed_cat_laptops", "seed_cat_tshirts", "seed_cat_shoes", "seed_cat_home", "seed_cat_books"];

function get(path, name) {
  const res = http.get(`${BASE}${path}`, { tags: { name, step: String(stepNow()) } });
  if (res.status === 429) rateLimited.add(1);
  check(res, { "read answered 200": (r) => r.status === 200 });
  return res;
}

export function reads(data) {
  const roll = Math.random() * 100;
  if (roll < 20) {
    get("/catalog/categories", "GET /catalog/categories");
  } else if (roll < 35) {
    get("/catalog/products?limit=20", "GET /catalog/products - newest");
  } else if (roll < 60) {
    get(`/catalog/products?search=${encodeURIComponent(pick(SEARCHES))}&page=${between(1, 3)}&limit=20`, "GET /catalog/products - search");
  } else if (roll < 72) {
    get(`/catalog/products?categoryId=${pick(LEAF_CATEGORIES)}&page=${between(1, 3)}&limit=20`, "GET /catalog/products - category");
  } else if (roll < 80) {
    get(`/catalog/products?sort=${pick(["price_asc", "price_desc"])}&page=${between(1, 5)}&limit=20&inStock=true`, "GET /catalog/products - price sort");
  } else if (roll < 97) {
    get(`/catalog/products/${pick(data.products).id}`, "GET /catalog/products/:id");
  } else {
    get("/catalog/products/facets", "GET /catalog/products/facets");
  }
}

export function buyer(data) {
  // A different user each time round the pool: the pool is far bigger than the buyers per minute
  const user = users[exec.scenario.iterationInTest % users.length];
  const step = String(stepNow());
  const headers = { Authorization: `Bearer ${user.token}`, "Content-Type": "application/json" };

  const added = http.post(`${BASE}/cart/items`, JSON.stringify({ skuId: pick(data.products).skuId, quantity: 1 }), {
    headers,
    tags: { name: "POST /cart/items", step },
  });
  if (added.status === 429) rateLimited.add(1);
  if (added.status < 200 || added.status >= 300) return;

  const order = http.post(`${BASE}/orders`, JSON.stringify({ addressId: user.addressId, paymentMethod: "COD" }), {
    headers: { ...headers, "Idempotency-Key": `bp-${RUN}-${exec.scenario.iterationInTest}` },
    tags: { name: "POST /orders", step },
  });
  if (order.status === 429) rateLimited.add(1);
  if (order.status === 201) ordersPlaced.add(1);
  if (order.status === 409) ordersSoldOut.add(1);
  check(order, { "order placed or sold out": (r) => r.status === 201 || r.status === 409 });
}

export function handleSummary(data) {
  const lines = [];
  const count = (name) => (data.metrics[name] ? data.metrics[name].values.count : 0);
  const all = data.metrics.http_req_duration.values;
  lines.push(`requests=${data.metrics.http_reqs.values.count}  average rps=${data.metrics.http_reqs.values.rate.toFixed(0)}  failed=${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)}%  dropped iterations=${count("dropped_iterations")}  peak virtual users=${data.metrics.vus_max.values.max}`);
  lines.push(`ALL  med=${all.med.toFixed(0)}ms  p95=${all["p(95)"].toFixed(0)}ms  p99=${all["p(99)"].toFixed(0)}ms  max=${all.max.toFixed(0)}ms`);
  lines.push("");
  lines.push("step  target reads/s   requests/s(real)   med      p95      p99      max     failed");
  STEPS.forEach((target, index) => {
    const d = data.metrics[`http_req_duration{step:${index + 1}}`];
    const f = data.metrics[`http_req_failed{step:${index + 1}}`];
    if (!d || !d.values || d.values.med === undefined) {
      lines.push(`${String(index + 1).padStart(4)}  ${String(target).padStart(14)}   (not reached)`);
      return;
    }
    const seconds = RAMP + HOLD; // the climb and the hold of this step
    const real = ((f.values.passes + f.values.fails) / seconds).toFixed(0);
    lines.push(
      `${String(index + 1).padStart(4)}  ${String(target).padStart(14)}   ${real.padStart(16)}   ${(d.values.med.toFixed(0) + "ms").padStart(7)}  ${(d.values["p(95)"].toFixed(0) + "ms").padStart(7)}  ${(d.values["p(99)"].toFixed(0) + "ms").padStart(7)}  ${(d.values.max.toFixed(0) + "ms").padStart(7)}  ${(f.values.rate * 100).toFixed(2).padStart(6)}%`,
    );
  });
  lines.push("");
  lines.push(`orders placed=${count("orders_placed")}  sold out=${count("orders_sold_out")}  rate limited (429)=${count("rate_limited")}`);
  const failed = Object.entries(data.metrics).filter(([, m]) => m.thresholds && Object.values(m.thresholds).some((t) => !t.ok)).map(([k]) => k);
  lines.push(failed.length ? `TRIPWIRE HIT: ${failed.join(", ")}` : "No tripwire hit");
  return { stdout: lines.join("\n") + "\n", "test/load/reports/breakpoint-result.json": JSON.stringify(data) };
}
