// "Can it carry 5,000 people online at the same moment?" (closed model: every virtual user is a person who stays,
// acts, thinks, acts again, so the number of people is fixed and the load follows from how fast the system answers).
//
//   guests    4,000  browse the catalog, never sign in      (page view every 5 to 9 s)
//   accounts    600  signed in: orders, addresses            (every 15 to 25 s)
//   carts       300  signed in: cart                         (every 15 to 25 s)
//   checkouts   100  signed in: buy (COD or online)          (one order a minute)
//
// Phases: climb (RAMP_MIN) -> warm-up at full load (WARMUP_MIN, not judged: JIT and cold caches) -> steady
// (STEADY_MIN, judged) -> ramp down. The limits in lib.js apply to the steady phase only.
//
//   k6 run load-test/ccu/ccu-5000.js
//   k6 run -e SCALE=0.7 -e STEADY_MIN=60 load-test/ccu/ccu-5000.js          the long run at 70% of the model
//   k6 run -e GUESTS=400 -e ACCOUNTS=60 -e CARTS=30 -e CHECKOUTS=10 -e STEADY_MIN=1 -e RAMP_MIN=1 -e WARMUP_MIN=0 load-test/ccu/ccu-5000.js   (a quick check)
import exec from "k6/execution";
import { sleep } from "k6";
import {
  MODEL, userOfVu, guestPageView, accountVisit, cartVisit, checkoutVisit, thinkBetweenVisits,
  setTimeline, checkReady, limits, reportLines, writeReport,
} from "./lib.js";

const minutes = (name, fallback) => (__ENV[name] === undefined ? fallback : Number(__ENV[name]));
const RAMP = minutes("RAMP_MIN", 3) * 60;
const WARMUP = minutes("WARMUP_MIN", 2) * 60;
const STEADY = minutes("STEADY_MIN", 15) * 60;

// What phase of the test it is, from the seconds since the start
setTimeline((elapsed) => ({ phase: elapsed < RAMP + WARMUP ? "warmup" : elapsed < RAMP + WARMUP + STEADY ? "steady" : "rampdown" }));

const people = (count) => ({
  executor: "ramping-vus",
  startVUs: 0,
  stages: [
    { duration: `${RAMP}s`, target: count },
    { duration: `${WARMUP + STEADY}s`, target: count },
    { duration: "60s", target: 0 },
  ],
  gracefulRampDown: "30s",
});

export const options = {
  scenarios: {
    guests: { ...people(MODEL.guests), exec: "guests" },
    accounts: { ...people(MODEL.accounts), exec: "accounts" },
    carts: { ...people(MODEL.carts), exec: "carts" },
    checkouts: { ...people(MODEL.checkouts), exec: "checkouts" },
  },
  thresholds: {
    ...limits(["phase:steady"]),
    // Safety stop: when a fifth of everything is bad for good, the answer is already clear
    "bad_request{phase:steady}": [
      "rate<0.01",
      // delayAbortEval counts from the START of the test, so wait for the climb and warm-up plus 2 minutes of steady
      // phase: the first steady samples alone would otherwise stop the test before anything is measured
      { threshold: "rate<0.2", abortOnFail: true, delayAbortEval: `${RAMP + WARMUP + 120}s` },
    ],
    ...reportLines(["phase:steady"]),
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

export function setup() {
  checkReady();
}

export function guests() {
  guestPageView();
  thinkBetweenVisits(MODEL.guestThink);
}
export function accounts() {
  accountVisit(userOfVu("accounts"));
  thinkBetweenVisits(MODEL.accountThink);
}
export function carts() {
  cartVisit(userOfVu("carts"));
  thinkBetweenVisits(MODEL.cartThink);
}
export function checkouts() {
  // stagger the first order, so the 100 people do not all press "order" in the same second
  if (exec.vu.iterationInScenario === 0) sleep(Math.random() * MODEL.checkoutThink[1]);
  checkoutVisit(userOfVu("checkouts"));
  thinkBetweenVisits(MODEL.checkoutThink);
}

export function handleSummary(data) {
  const people = MODEL.guests + MODEL.accounts + MODEL.carts + MODEL.checkouts;
  return writeReport("ccu-5000", data, {
    title: `${people} people online (closed model)`,
    tagList: ["phase:steady"],
    steadySeconds: STEADY,
    notes: [`Model: ${MODEL.guests} guests, ${MODEL.accounts} account, ${MODEL.carts} cart, ${MODEL.checkouts} checkout. Steady phase = ${STEADY / 60} min after ${(RAMP + WARMUP) / 60} min of climb and warm-up.`],
  });
}
