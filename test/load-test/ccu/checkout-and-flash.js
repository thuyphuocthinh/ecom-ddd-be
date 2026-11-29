// The write side: placing orders, with browsing going on at the same time (writes slow the reads down, so they are
// never measured alone).
//
//   PROFILE=steady   a steady stream of orders (ORDERS_PER_SEC, DURATION_MIN minutes)
//   PROFILE=ladder   orders per second climbed in steps (ORDER_STEPS), each held HOLD_MIN minutes: where do orders break
//   PROFILE=flash    FLASH_USERS people try to buy the last units of ONE product within SPREAD_SEC seconds
//
// Behind all three, guests browse at BACKGROUND_RPS requests per second (0 = nobody else around).
//
//   k6 run -e PROFILE=steady load-test/ccu/checkout-and-flash.js
//   k6 run -e PROFILE=ladder -e ORDER_STEPS=2,5,10,20,40 load-test/ccu/checkout-and-flash.js
//   node load-test/ccu/verify.mjs flash-reset 50      and then:     k6 run -e PROFILE=flash -e FLASH_USERS=500 load-test/ccu/checkout-and-flash.js
//   node load-test/ccu/verify.mjs flash-check 50      (afterwards: nothing oversold?)
import exec from "k6/execution";
import { check, sleep } from "k6";
import { Counter } from "k6/metrics";
import {
  RUN, req, userOfArrival, userIn, guestPageView, checkoutVisit, useOpenModel, setTimeline, checkReady,
  limits, reportLines, writeReport, unexpected,
} from "./lib.js";

useOpenModel();

const PROFILE = __ENV.PROFILE || "steady";
const BACKGROUND_RPS = Number(__ENV.BACKGROUND_RPS ?? 300);
const GUEST_REQUESTS_PER_VIEW = 1.95; // average of guestPageView(): the page views per second follow from the requests per second
const HOLD = Number(__ENV.HOLD_MIN || 2) * 60;
const RAMP = 10;
const FLASH_SKU = __ENV.FLASH_SKU || "seed_sku_flash";
const FLASH_USERS = Number(__ENV.FLASH_USERS || 500);
const SPREAD = Number(__ENV.SPREAD_SEC || 1.5);

const flashCreated = new Counter("flash_created");
const flashSoldOut = new Counter("flash_sold_out");

const ORDER_STEPS = (__ENV.ORDER_STEPS || "2,5,10,20,40").split(",").map(Number);
setTimeline((elapsed) => (PROFILE === "ladder" ? { step: String(Math.min(ORDER_STEPS.length, Math.floor(elapsed / (RAMP + HOLD)) + 1)) } : { phase: PROFILE }));

function scenarios() {
  const background =
    BACKGROUND_RPS > 0
      ? {
          background_reads: {
            executor: "constant-arrival-rate",
            rate: Math.max(1, Math.round(BACKGROUND_RPS / GUEST_REQUESTS_PER_VIEW)),
            timeUnit: "1s",
            duration: PROFILE === "flash" ? "40s" : `${(PROFILE === "ladder" ? ORDER_STEPS.length * (RAMP + HOLD) : Number(__ENV.DURATION_MIN || 10) * 60) + 10}s`,
            preAllocatedVUs: 100,
            maxVUs: 2000,
            exec: "background",
          },
        }
      : {};
  if (PROFILE === "flash") {
    return {
      ...background,
      flash: { executor: "per-vu-iterations", vus: FLASH_USERS, iterations: 1, maxDuration: "2m", startTime: "5s", exec: "flash" },
    };
  }
  if (PROFILE === "ladder") {
    const stages = ORDER_STEPS.flatMap((rate) => [{ duration: `${RAMP}s`, target: rate }, { duration: `${HOLD}s`, target: rate }]);
    return {
      ...background,
      orders: { executor: "ramping-arrival-rate", startRate: 1, timeUnit: "1s", preAllocatedVUs: 50, maxVUs: 2000, stages, exec: "order" },
    };
  }
  return {
    ...background,
    orders: {
      executor: "constant-arrival-rate",
      rate: Number(__ENV.ORDERS_PER_SEC || 2),
      timeUnit: "1s",
      duration: `${Number(__ENV.DURATION_MIN || 10)}m`,
      preAllocatedVUs: 50,
      maxVUs: 1000,
      exec: "order",
    },
  };
}

export const options = {
  scenarios: scenarios(),
  thresholds: {
    ...(PROFILE === "ladder" ? {} : limits()),
    ...(PROFILE === "ladder"
      ? { bad_request: [{ threshold: "rate<0.2", abortOnFail: true, delayAbortEval: "60s" }], rate_limited: ["count==0"] }
      : {}),
    flow_unexpected: ["count==0"],
    ...reportLines([], PROFILE === "ladder" ? ORDER_STEPS.flatMap((_, index) => [`step:${index + 1}`, `step:${index + 1},kind:read`, `step:${index + 1},kind:write`]) : []),
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

export function setup() {
  checkReady();
}

export function background() {
  guestPageView();
}

export function order() {
  checkoutVisit(userOfArrival("checkouts"));
}

// 500 different people press "buy" within a second or two. The stock is small, so most must hear "sold out" (409),
// the ones who got it must never be more than the stock (verify.mjs flash-check), and a second press with the
// same key must give the same answer and never a second order.
export function flash() {
  const user = userIn("all", exec.scenario.iterationInTest);
  sleep(Math.random() * SPREAD);

  req("DELETE", "/cart", "DELETE /cart", { user });
  const added = req("POST", "/cart/items", "POST /cart/items - flash", { user, body: { skuId: FLASH_SKU, quantity: 1 } });
  if (added.status < 200 || added.status >= 300) {
    unexpected.add(1);
    return;
  }
  const key = `ccuflash-${RUN}-${exec.scenario.iterationInTest}`.slice(0, 100);
  const body = { addressId: user.addressId, paymentMethod: "COD" };
  const first = req("POST", "/orders", "POST /orders - flash", { user, body, key });
  if (first.status === 201) flashCreated.add(1);
  else if (first.status === 409) flashSoldOut.add(1);
  else unexpected.add(1);

  const again = req("POST", "/orders", "POST /orders - flash retry", { user, body, key });
  check(again, {
    "retry gives the same answer": (r) => (first.status === 201 ? r.status === 200 && r.headers["Idempotency-Replayed"] === "true" : r.status === first.status),
  });
}

export function handleSummary(data) {
  const created = data.metrics.flash_created ? data.metrics.flash_created.values.count : 0;
  const soldOut = data.metrics.flash_sold_out ? data.metrics.flash_sold_out.values.count : 0;
  const notes = [];
  if (PROFILE === "flash") notes.push(`Flash sale: ${created} orders created, ${soldOut} told "sold out", of ${FLASH_USERS} people. Now run: node load-test/ccu/verify.mjs flash-check <stock before the run>`);
  const steps = PROFILE === "ladder" ? { list: ORDER_STEPS.map((rate, index) => ({ index: index + 1, label: `${rate} orders/s`, seconds: RAMP + HOLD })) } : null;
  return writeReport(`checkout-${PROFILE}`, data, { title: `Checkout: ${PROFILE}, browsing in the background at ${BACKGROUND_RPS} requests/s`, steps, notes });
}
