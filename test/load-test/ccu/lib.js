// Shared parts of the 5,000-visitor tests (k6): the model of who is online, what each kind of visitor does,
// how a request is measured, and how the report is written. See README.md.
import http from "k6/http";
import exec from "k6/execution";
import { check, sleep } from "k6";
import { SharedArray } from "k6/data";
import { Counter, Rate } from "k6/metrics";

// ---- settings (every one can be changed with -e NAME=value) ------------------------------------------
const num = (name, fallback) => (__ENV[name] === undefined ? fallback : Number(__ENV[name]));
const range = (name, fallback) => (__ENV[name] ? __ENV[name].split(",").map(Number) : fallback);

export const BASE = __ENV.BASE || "http://localhost/api/v1";
export const RUN = __ENV.RUN_ID || String(Date.now());
// A request slower than this counts as bad, even when it answered 200: a page that takes 11 s is not "up"
export const SLOW_MS = num("SLOW_MS", 2000);
const ZIPF = num("ZIPF", 1); // 1 = a few products get most of the views; 0 = every product equally likely
const ONLINE_SHARE = num("ONLINE_SHARE", 0.2); // share of orders paid online; the rest is cash on delivery
const SCALE = num("SCALE", 1); // 0.7 = 70% of the model, for the long run

// The model of 5,000 people online at the same moment. "think" is the seconds between two actions of one person.
// The people per group and their pace give the load: requests per second = people / think * requests per action.
export const MODEL = {
  guests: Math.round(num("GUESTS", 4000) * SCALE), // browse, never sign in
  guestThink: range("GUEST_THINK", [5, 9]), // between two page views
  accounts: Math.round(num("ACCOUNTS", 600) * SCALE), // signed in, look at orders and addresses
  accountThink: range("ACCOUNT_THINK", [15, 25]),
  carts: Math.round(num("CARTS", 300) * SCALE), // signed in, fill a cart
  cartThink: range("CART_THINK", [15, 25]),
  checkouts: Math.round(num("CHECKOUTS", 100) * SCALE), // signed in, placing an order (the API allows 10 orders a minute per user)
  checkoutThink: range("CHECKOUT_THINK", [55, 65]),
};
const average = (pair) => (pair[0] + pair[1]) / 2;
/** Actions per second one group produces in steady state (used by the arrival-rate tests). */
export const perSecond = (people, think) => people / average(think);

// ---- who is signed in: one user per virtual user, in a slice of users.json that only that group uses ----------
const users = new SharedArray("users", () => JSON.parse(open("../users.json")));
const accountsFrom = 0;
const cartsFrom = accountsFrom + num("ACCOUNT_USERS", 1000);
const checkoutsFrom = cartsFrom + num("CART_USERS", 500);
export const POOLS = {
  accounts: [accountsFrom, cartsFrom],
  carts: [cartsFrom, checkoutsFrom],
  checkouts: [checkoutsFrom, users.length],
  all: [0, users.length],
};
export function userIn(pool, index) {
  const [from, to] = POOLS[pool];
  return users[from + (index % (to - from))];
}
/**
 * The user of this virtual user (closed model: a virtual user is a person who stays). k6 has no number of a virtual user
 * inside its scenario, so the number in the whole test is used: the groups are bigger than their people (see POOLS), and a
 * user shared by two virtual users is far from the limits of 60 reads and 10 orders a minute.
 */
export const userOfVu = (pool) => userIn(pool, exec.vu.idInTest);
/** The user of this run of the journey (open model: a new person arrives every time). */
export const userOfArrival = (pool) => userIn(pool, exec.scenario.iterationInTest);

// ---- what visitors browse (node load-test/ccu/prepare-catalog.mjs) -------------------------------------
const catalogFile = () => JSON.parse(open("./catalog.json"));
const products = new SharedArray("products", () => catalogFile().products);
const terms = new SharedArray("terms", () => catalogFile().terms);
const categories = new SharedArray("categories", () => catalogFile().categories);

/** A position in a list of n, where the first ones are far more popular (Zipf's law, like real shop traffic). */
export function zipfIndex(n) {
  const u = Math.random();
  const rank = ZIPF === 1 ? Math.pow(n, u) : Math.pow(1 + u * (Math.pow(n, 1 - ZIPF) - 1), 1 / (1 - ZIPF));
  return Math.min(n - 1, Math.max(0, Math.floor(rank) - 1));
}
const popular = (list) => list[zipfIndex(list.length)];
const between = (low, high) => low + Math.random() * (high - low);
const pageNumber = (most) => 1 + zipfIndex(most); // the API stops at page 20 with 50 per page, and nobody goes that deep

// ---- open or closed model: how long a person pauses inside one visit ------------------------------------------
let open_ = false;
/** Arrival-rate tests call this: there a visit is one quick pass, the pauses between visits come from the arrival rate. */
export const useOpenModel = () => {
  open_ = true;
};
export const pause = (low, high) => sleep(open_ ? 0.05 : between(low, high));
export const thinkBetweenVisits = (pair) => sleep(between(pair[0], pair[1]));

// ---- tags: which phase or step of the test a request belongs to --------------------------------------------------
let tagsNow = () => ({});
/** A test says how to tell the phase (closed model) or the step (ladder) from the seconds since it started. */
export const setTimeline = (fromElapsedSeconds) => {
  tagsNow = () => fromElapsedSeconds(exec.instance.currentTestRunDuration / 1000);
};

// ---- measuring -----------------------------------------------------------------------------------------------------
// bad_request: a failed request, an unexpected 4xx, or one slower than SLOW_MS. One sample per request, so the
// number of samples is also the number of requests (the report uses that to give real requests per second).
export const bad = new Rate("bad_request");
export const rateLimited = new Counter("rate_limited");
export const ordersCreated = new Counter("orders_created");
export const ordersSoldOut = new Counter("orders_sold_out");
export const ordersCancelled = new Counter("orders_cancelled");
export const paymentsStarted = new Counter("payments_started");
export const unexpected = new Counter("flow_unexpected");

// 409 is a normal answer (sold out, cannot cancel any more); anything else outside 2xx counts as failed
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 299 }, 409));

function note(res, tags) {
  if (res.status === 429) rateLimited.add(1, tags);
  const unexpected4xx = res.status >= 400 && res.status < 500 && res.status !== 409 && res.status !== 429;
  bad.add(res.status === 0 || res.status >= 500 || unexpected4xx || res.timings.duration > SLOW_MS, tags);
}

/** One request, named by endpoint (so /products/<id> is one line in the report, not 3,000). */
export function req(method, path, name, { user, body, key } = {}) {
  const tags = { name, kind: method === "GET" ? "read" : "write", ...tagsNow() };
  const headers = {};
  if (user) headers.Authorization = `Bearer ${user.token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (key) headers["Idempotency-Key"] = key;
  const res = http.request(method, `${BASE}${path}`, body === undefined ? null : JSON.stringify(body), { headers, tags });
  note(res, tags);
  return res;
}

/** Several reads at the same time, like a browser loading one page. */
function readTogether(list) {
  const tags = tagsNow();
  const calls = list.map(({ path, name }) => ({
    method: "GET",
    url: `${BASE}${path}`,
    params: { tags: { name, kind: "read", ...tags } },
  }));
  const responses = http.batch(calls);
  responses.forEach((res, index) => note(res, calls[index].params.tags));
  return responses;
}

const json = (res) => {
  try {
    return res.json();
  } catch (e) {
    return null;
  }
};

// ---- the visits ---------------------------------------------------------------------------------------------------
const N = "GET /catalog/products";

/** A guest looks at one page: the home page, a search, a category, a price sort, or a product. */
export function guestPageView() {
  const roll = Math.random() * 100;
  if (roll < 20) {
    readTogether([{ path: "/catalog/categories", name: "GET /catalog/categories" }, { path: "/catalog/products?limit=20", name: `${N} - newest` }]);
  } else if (roll < 45) {
    const term = encodeURIComponent(popular(terms));
    const sort = Math.random() < 0.6 ? "relevance" : "price_asc";
    readTogether([
      { path: `/catalog/products?search=${term}&sort=${sort}&page=${pageNumber(5)}&limit=20`, name: `${N} - search` },
      { path: `/catalog/products/facets?search=${term}`, name: `${N}/facets - search` },
    ]);
  } else if (roll < 60) {
    const category = popular(categories);
    readTogether([
      { path: `/catalog/products?categoryId=${category}&page=${pageNumber(5)}&limit=20`, name: `${N} - category` },
      { path: "/catalog/products/facets", name: `${N}/facets` },
    ]);
  } else if (roll < 65) {
    req("GET", `/catalog/products?sort=${Math.random() < 0.5 ? "price_asc" : "price_desc"}&page=${pageNumber(5)}&limit=20&inStock=true`, `${N} - price sort`);
  } else {
    readTogether([
      { path: `/catalog/products/${popular(products).id}`, name: `${N}/:id` },
      { path: `/catalog/products?categoryId=${popular(categories)}&limit=8`, name: `${N} - related` },
    ]);
  }
}

/** A signed-in user checks their account: profile, orders, counts, addresses, one order. */
export function accountVisit(user) {
  req("GET", "/users/me", "GET /users/me", { user });
  const list = req("GET", "/orders?limit=20", "GET /orders", { user });
  req("GET", "/orders/counts", "GET /orders/counts", { user });
  if (Math.random() < 0.4) req("GET", "/users/me/addresses", "GET /users/me/addresses", { user });
  const orders = (json(list) || {}).data || [];
  if (orders.length > 0 && Math.random() < 0.5) {
    const order = orders[Math.floor(Math.random() * orders.length)];
    req("GET", `/orders/${order.id}`, "GET /orders/:id", { user });
  }
}

/** A signed-in user looks at the cart and puts something in it; sometimes empties it. */
export function cartVisit(user) {
  req("GET", "/cart", "GET /cart", { user });
  pause(1, 3);
  const added = req("POST", "/cart/items", "POST /cart/items", {
    user,
    body: { skuId: popular(products).skuId, quantity: 1 + Math.floor(Math.random() * 2) },
  });
  check(added, { "add to cart 2xx": (r) => r.status >= 200 && r.status < 300 });
  if (Math.random() < 0.3) req("GET", "/cart", "GET /cart - after adding", { user });
  if (Math.random() < 0.25) req("DELETE", "/cart", "DELETE /cart", { user });
}

/**
 * A signed-in user buys: one or two items, then the order, then looks at it. A fifth pay online (the payment is
 * started right after), a few press "order" a second time with the same key (a retry), and a few cancel.
 */
export function checkoutVisit(user) {
  for (let i = 0; i < 1 + Math.floor(Math.random() * 2); i++) {
    req("POST", "/cart/items", "POST /cart/items", { user, body: { skuId: popular(products).skuId, quantity: 1 } });
    pause(0.5, 1.5);
  }
  req("GET", "/cart", "GET /cart - before ordering", { user });
  pause(1, 3);

  const key = `ccu-${RUN}-${exec.scenario.iterationInTest}`.slice(0, 100);
  const online = Math.random() < ONLINE_SHARE;
  const body = { addressId: user.addressId, paymentMethod: online ? "ONLINE" : "COD" };
  const order = req("POST", "/orders", "POST /orders", { user, body, key });
  check(order, { "order placed (or sold out)": (r) => r.status === 201 || r.status === 409 });
  if (order.status === 409) {
    ordersSoldOut.add(1);
    req("DELETE", "/cart", "DELETE /cart", { user });
    return;
  }
  if (order.status !== 201) return; // already counted as bad
  ordersCreated.add(1);
  const id = ((json(order) || {}).data || {}).id;
  if (!id) return;

  req("GET", `/orders/${id}`, "GET /orders/:id", { user });
  if (online) {
    const payment = req("POST", `/orders/${id}/payments`, "POST /orders/:id/payments", { user, key: `pay-${key}`.slice(0, 100) });
    check(payment, { "payment started": (r) => r.status === 201 || r.status === 200 });
    if (payment.status === 201) paymentsStarted.add(1);
  }
  if (Math.random() < 0.05) {
    // The customer presses "order" again: the same key must answer the same order, and never make a second one
    const again = req("POST", "/orders", "POST /orders - retry", { user, body, key });
    const replayed = json(again);
    check(again, {
      "retry gives 200 and Idempotency-Replayed": (r) => r.status === 200 && r.headers["Idempotency-Replayed"] === "true",
      "retry returns the same order": () => replayed && replayed.data && replayed.data.id === id,
    });
  }
  if (!online && Math.random() < 0.03) {
    const cancelled = req("POST", `/orders/${id}/cancel`, "POST /orders/:id/cancel", { user });
    check(cancelled, { "order cancelled": (r) => r.status === 200 });
    if (cancelled.status === 200) ordersCancelled.add(1);
  }
}

// ---- before the test: is everything there ---------------------------------------------------------------------------
export function checkReady() {
  if (users.length < POOLS.checkouts[0] + 20) {
    throw new Error(`users.json has ${users.length} users; the groups need at least ${POOLS.checkouts[0] + 20}. Run: USERS=3000 node load-test/prepare.mjs`);
  }
  const probe = http.get(`${BASE}/users/me`, { headers: { Authorization: `Bearer ${users[0].token}` }, tags: { name: "setup" } });
  if (probe.status !== 200) {
    throw new Error(`The first test user is refused (${probe.status}). The tokens last 3 hours: run node load-test/prepare.mjs again (and use the same JWT_ACCESS_SECRET as the backends)`);
  }
  const catalog = http.get(`${BASE}/catalog/categories`, { tags: { name: "setup" } });
  if (catalog.status !== 200) throw new Error(`The catalog does not answer (${catalog.status}) at ${BASE}`);
}

// ---- thresholds ---------------------------------------------------------------------------------------------------------
// Limits a customer would feel (edit here). Reads: product pages and lists. Writes: cart, order, payment.
export const LIMITS = { readP95: 500, readP99: 1500, writeP95: 1000, writeP99: 2500, badRate: 0.01 };

/** `tagList` narrows a metric to a part of the test, e.g. ["phase:steady"]. */
export function limits(tagList = []) {
  const withTags = (...tags) => (tags.length + tagList.length ? `{${[...tags, ...tagList].join(",")}}` : "");
  return {
    [`http_req_duration${withTags("kind:read")}`]: [`p(95)<${LIMITS.readP95}`, `p(99)<${LIMITS.readP99}`],
    [`http_req_duration${withTags("kind:write")}`]: [`p(95)<${LIMITS.writeP95}`, `p(99)<${LIMITS.writeP99}`],
    [`bad_request${withTags()}`]: [`rate<${LIMITS.badRate}`],
    rate_limited: ["count==0"], // a 429 means the test is faster than its pool of users allows, so the test is wrong
  };
}

export const ENDPOINTS = [
  "GET /catalog/categories", "GET /catalog/products - newest", "GET /catalog/products - search", "GET /catalog/products/facets - search",
  "GET /catalog/products - category", "GET /catalog/products/facets", "GET /catalog/products - price sort",
  "GET /catalog/products/:id", "GET /catalog/products - related", "GET /users/me", "GET /orders", "GET /orders/counts",
  "GET /users/me/addresses", "GET /orders/:id", "GET /cart", "GET /cart - after adding", "GET /cart - before ordering",
  "POST /cart/items", "DELETE /cart", "POST /orders", "POST /orders - retry", "POST /orders/:id/payments", "POST /orders/:id/cancel",
  "POST /cart/items - flash", "POST /orders - flash", "POST /orders - flash retry",
];

/**
 * k6 keeps a line in the report only for a metric that a threshold mentions, so each endpoint gets one that never
 * fails (max >= 0): it is there for the report, not as a limit.
 */
export function reportLines(tagList = [], extraTags = []) {
  const out = {};
  const suffix = tagList.length ? `,${tagList.join(",")}` : "";
  for (const name of ENDPOINTS) out[`http_req_duration{name:${name}${suffix}}`] = ["max>=0"];
  for (const tags of extraTags) {
    out[`http_req_duration{${tags}}`] = ["max>=0"];
    out[`bad_request{${tags}}`] = ["rate>=0"];
  }
  return out;
}

// ---- the report -------------------------------------------------------------------------------------------------------------
const ms = (value) => (value === undefined ? "-" : `${value.toFixed(0)}ms`);
const pad = (text, width) => String(text).padStart(width);

/** One text report (also saved as results/<name>.md and results/<name>.json). */
export function writeReport(name, data, { tagList = [], steps = null, steadySeconds = 0, title = name, notes = [] } = {}) {
  const lines = [`# ${title}`, ""];
  const metric = (key) => data.metrics[key];
  const count = (key) => (metric(key) ? metric(key).values.count : 0);
  const suffix = tagList.length ? `,${tagList.join(",")}` : "";
  const part = tagList.length ? ` (${tagList.join(", ")})` : "";

  const badAll = metric("bad_request") ? metric("bad_request").values : { rate: 0, passes: 0, fails: 0 };
  lines.push(`requests=${data.metrics.http_reqs.values.count}  average per second=${data.metrics.http_reqs.values.rate.toFixed(0)}  bad=${(badAll.rate * 100).toFixed(2)}%  rate limited (429)=${count("rate_limited")}  dropped iterations=${count("dropped_iterations")}  peak virtual users=${data.metrics.vus_max.values.max}`);
  lines.push(`orders created=${count("orders_created")}  sold out=${count("orders_sold_out")}  cancelled=${count("orders_cancelled")}  payments started=${count("payments_started")}  unexpected=${count("flow_unexpected")}`);
  lines.push("");

  if (!steps) lines.push(`## Reads and writes${part}`, "", "| kind | p95 | p99 | max | limit p95 / p99 |", "|---|---:|---:|---:|---|");
  for (const [kind, p95, p99] of steps ? [] : [["read", LIMITS.readP95, LIMITS.readP99], ["write", LIMITS.writeP95, LIMITS.writeP99]]) {
    const m = metric(`http_req_duration{kind:${kind}${suffix}}`);
    lines.push(m && m.values ? `| ${kind} | ${ms(m.values["p(95)"])} | ${ms(m.values["p(99)"])} | ${ms(m.values.max)} | ${p95} ms / ${p99} ms |` : `| ${kind} | - | - | - | ${p95} ms / ${p99} ms |`);
  }

  if (steps) {
    lines.push("", "## Steps", "", "| step | load | requests per second (real) | read p95 | read p99 | write p95 | write p99 | bad | limits |", "|---:|---|---:|---:|---:|---:|---:|---:|---|");
    for (const step of steps.list) {
      const total = metric(`bad_request{step:${step.index}}`);
      const reads = metric(`http_req_duration{step:${step.index},kind:read}`);
      const writes = metric(`http_req_duration{step:${step.index},kind:write}`);
      if (!total || !total.values || total.values.passes + total.values.fails === 0) {
        lines.push(`| ${step.index} | ${step.label} | (not reached) | | | | | | |`);
        continue;
      }
      const real = (total.values.passes + total.values.fails) / step.seconds;
      const read = reads && reads.values ? reads.values : {};
      const write = writes && writes.values ? writes.values : {};
      const held =
        (read["p(95)"] === undefined || (read["p(95)"] < LIMITS.readP95 && read["p(99)"] < LIMITS.readP99)) &&
        (write["p(95)"] === undefined || (write["p(95)"] < LIMITS.writeP95 && write["p(99)"] < LIMITS.writeP99)) &&
        total.values.rate < LIMITS.badRate;
      lines.push(`| ${step.index} | ${step.label} | ${real.toFixed(0)} | ${ms(read["p(95)"])} | ${ms(read["p(99)"])} | ${ms(write["p(95)"])} | ${ms(write["p(99)"])} | ${(total.values.rate * 100).toFixed(2)}% | ${held ? "held" : "**BROKEN**"} |`);
    }
  } else if (tagList.length) {
    const total = metric(`bad_request{${tagList.join(",")}}`);
    if (total && total.values && steadySeconds) {
      lines.push("", `Real requests per second${part}: ${((total.values.passes + total.values.fails) / steadySeconds).toFixed(0)}  bad: ${(total.values.rate * 100).toFixed(2)}%`);
    }
  }

  lines.push("", `## Endpoints${part}`, "", "| endpoint | median | p95 | p99 | max |", "|---|---:|---:|---:|---:|");
  for (const endpoint of ENDPOINTS) {
    const m = metric(`http_req_duration{name:${endpoint}${suffix}}`);
    if (m && m.values && m.values.med !== undefined && m.values.max > 0) lines.push(`| ${endpoint} | ${ms(m.values.med)} | ${ms(m.values["p(95)"])} | ${ms(m.values["p(99)"])} | ${ms(m.values.max)} |`);
  }

  const failed = [];
  for (const [key, m] of Object.entries(data.metrics)) {
    for (const [rule, outcome] of Object.entries(m.thresholds || {})) if (!outcome.ok) failed.push(`${key} ${rule}`);
  }
  lines.push("", failed.length ? `**LIMITS BROKEN:** ${failed.join("; ")}` : "**ALL LIMITS HELD**");
  for (const note of notes) lines.push("", note);

  const text = lines.join("\n") + "\n";
  return {
    stdout: text,
    [`test/load-test/ccu/results/${name}-${RUN}.md`]: text,
    [`test/load-test/ccu/results/${name}-${RUN}.json`]: JSON.stringify(data),
  };
}
