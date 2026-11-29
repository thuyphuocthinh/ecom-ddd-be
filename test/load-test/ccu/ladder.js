// "Where does it break?" (open model: new visitors keep arriving at a fixed rate, whatever the system does. If it
// slows down, the queue grows instead of the load easing off, which is what a real crowd does.)
//
// The same four groups as ccu-5000.js, as a rate of arriving visits (people / think time), climbed in steps:
// 30% of the model (warm-up and a first look), 60%, 100% (= the 5,000 people), 120%, 150%.
// Each step is held for HOLD_MIN minutes. Look at the step where the limits first break and where dropped iterations
// start: that step is the ceiling. With -e SCALE=2 the whole ladder doubles.
//
//   k6 run load-test/ccu/ladder.js
//   k6 run -e LADDER=30,60,100 -e HOLD_MIN=2 load-test/ccu/ladder.js
import {
  MODEL, perSecond, userOfArrival, guestPageView, accountVisit, cartVisit, checkoutVisit,
  useOpenModel, setTimeline, checkReady, reportLines, writeReport,
} from "./lib.js";

useOpenModel();

const PERCENTS = (__ENV.LADDER || "30,60,100,120,150").split(",").map(Number);
const HOLD = Number(__ENV.HOLD_MIN || 5) * 60;
const RAMP = 30; // seconds to climb to the next step
const WARM = Number(__ENV.WARM_SEC || 90); // seconds at the first step before step 1 counts: cold caches and JIT are not the real speed

// Which step it is now: 0 = warm-up, then 1..N
setTimeline((elapsed) => {
  const step = elapsed < WARM ? 0 : Math.min(PERCENTS.length, Math.floor((elapsed - WARM) / (RAMP + HOLD)) + 1);
  return { step: String(step) };
});

const rates = {
  guests: perSecond(MODEL.guests, MODEL.guestThink), // page views per second
  accounts: perSecond(MODEL.accounts, MODEL.accountThink),
  carts: perSecond(MODEL.carts, MODEL.cartThink),
  checkouts: perSecond(MODEL.checkouts, MODEL.checkoutThink),
};

function stages(rate) {
  const first = Math.max(1, Math.round((rate * PERCENTS[0]) / 100));
  const out = [{ duration: `${WARM}s`, target: first }];
  PERCENTS.forEach((percent) => {
    const target = Math.max(1, Math.round((rate * percent) / 100));
    out.push({ duration: `${RAMP}s`, target }, { duration: `${HOLD}s`, target });
  });
  out.push({ duration: "30s", target: 0 });
  return out;
}
const arrivals = (rate, exec, pre, max) => ({
  executor: "ramping-arrival-rate",
  startRate: 1,
  timeUnit: "1s",
  preAllocatedVUs: pre,
  maxVUs: max,
  stages: stages(rate),
  exec,
});

export const options = {
  scenarios: {
    guests: arrivals(rates.guests, "guests", 300, 4000),
    accounts: arrivals(rates.accounts, "accounts", 50, 600),
    carts: arrivals(rates.carts, "carts", 30, 400),
    checkouts: arrivals(rates.checkouts, "checkouts", 30, 600),
  },
  thresholds: {
    // Stop when a fifth of everything is bad for good (after the warm-up and the first steps)
    "bad_request": [{ threshold: "rate<0.2", abortOnFail: true, delayAbortEval: "90s" }],
    rate_limited: ["count==0"], // a 429 means the user pool is too small for this rate, so the run is not valid
    ...reportLines([], PERCENTS.flatMap((_, index) => [`step:${index + 1}`, `step:${index + 1},kind:read`, `step:${index + 1},kind:write`])),
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

export function setup() {
  checkReady();
}

export function guests() {
  guestPageView();
}
export function accounts() {
  accountVisit(userOfArrival("accounts"));
}
export function carts() {
  cartVisit(userOfArrival("carts"));
}
export function checkouts() {
  checkoutVisit(userOfArrival("checkouts"));
}

export function handleSummary(data) {
  const list = PERCENTS.map((percent, index) => ({ index: index + 1, label: `${percent}% of the model`, seconds: RAMP + HOLD }));
  return writeReport("ladder", data, {
    title: `Ladder ${PERCENTS.join("%, ")}% of ${MODEL.guests + MODEL.accounts + MODEL.carts + MODEL.checkouts} people`,
    steps: { list },
    notes: [
      `Arrivals per second at 100%: ${rates.guests.toFixed(0)} guest page views, ${rates.accounts.toFixed(1)} account visits, ${rates.carts.toFixed(1)} cart visits, ${rates.checkouts.toFixed(2)} checkouts.`,
      "The ceiling is the highest step where the limits held and no iterations were dropped. 'Real requests per second' counts the climb to the step too, so it reads a little low.",
    ],
  });
}
