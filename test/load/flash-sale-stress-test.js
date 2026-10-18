import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

// ---------------------------------------------------------------------------
// Flash Sale Concurrency Stress Test: Zero Overselling & Fast Rejection Verification
// Simulates 500-1,000 concurrent VUs attempting to place orders on a single
// high-demand SKU with exactly 50 items in stock within a tight window.
// ---------------------------------------------------------------------------

// Custom Metrics
const ordersCreated = new Counter('orders_created'); // Invariant: Exactly 50
const ordersOutOfStock = new Counter('orders_out_of_stock'); // Invariant: VUs - 50
const ordersServerError = new Counter('orders_server_error'); // Invariant: Exactly 0
const ordersRateLimited = new Counter('orders_rate_limited'); // Invariant: 0
const ordersOtherError = new Counter('orders_other_error');

const successDuration = new Trend('order_success_duration', true);
const rejectionDuration = new Trend('order_rejection_duration', true);

// Load pre-seeded user pool (each has an address, pre-filled cart, and valid JWT)
const users = JSON.parse(open('./flash-sale-users.json'));

const TARGET_VUS = Number(__ENV.VUS) || 500;

export const options = {
  scenarios: {
    flash_sale_spike: {
      executor: 'per-vu-iterations',
      vus: TARGET_VUS,
      iterations: 1,
      maxDuration: '30s',
    },
  },
  thresholds: {
    orders_created: ['count==50'],
    orders_server_error: ['count==0'],
    order_rejection_duration: ['p(95)<300'],
  },
};

const BASE_URL = __ENV.API_BASE_URL || 'http://localhost/api/v1';

export default function () {
  const vuIndex = (__VU - 1) % users.length;
  const user = users[vuIndex];
  const idempotencyKey = `fs-${user.userId}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;

  // Simulate human reaction time within a tight 1.5s flash sale window
  sleep(Math.random() * 1.5);

  const payload = JSON.stringify({
    addressId: user.addressId,
    paymentMethod: 'COD',
  });

  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${user.token}`,
    'Idempotency-Key': idempotencyKey,
    'Connection': 'keep-alive',
  };

  const res = http.post(`${BASE_URL}/orders`, payload, { headers });

  if (res.status === 201) {
    ordersCreated.add(1);
    successDuration.add(res.timings.duration);
  } else if (res.status === 409) {
    ordersOutOfStock.add(1);
    rejectionDuration.add(res.timings.duration);
  } else if (res.status === 429) {
    ordersRateLimited.add(1);
  } else if (res.status >= 500) {
    ordersServerError.add(1);
    console.error(`5xx Error for VU ${__VU}: ${res.status} - ${res.body}`);
  } else {
    ordersOtherError.add(1);
    console.warn(`Other status for VU ${__VU}: ${res.status} - ${res.body}`);
  }

  check(res, {
    'status is 201 or 409': (r) => r.status === 201 || r.status === 409,
  });
}
