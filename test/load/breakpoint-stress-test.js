import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

// ---------------------------------------------------------------------------
// Breakpoint Stress Test: Stepped Ramp-Up to Saturation
// Pushes traffic through Nginx Load Balancer to find the maximum capacity ceiling.
// ---------------------------------------------------------------------------

// Custom Metrics
const saturationErrors = new Counter('saturation_5xx_errors');
const catalogDuration = new Trend('catalog_read_duration', true);
const orderDuration = new Trend('order_write_duration', true);
const successRate = new Rate('success_rate');

export const options = {
  scenarios: {
    breakpoint_curve: {
      executor: 'ramping-arrival-rate',
      startRate: 50,              // 50 requests per second
      timeUnit: '1s',
      preAllocatedVUs: 200,       // Pre-allocate pool of Virtual Users
      maxVUs: 5000,               // Scale up to 5000 VUs (5000 CCU target)
      stages: [
        { duration: '20s', target: 200 },   // Warm-up to 200 RPS (~500 CCU)
        { duration: '30s', target: 800 },   // Step 1: 800 RPS (~1,500 CCU)
        { duration: '30s', target: 1800 },  // Step 2: 1,800 RPS (~3,000 CCU)
        { duration: '40s', target: 3000 },  // Step 3: 3,000 RPS (~5,000 CCU target)
        { duration: '15s', target: 0 },     // Cool-down
      ],
    },
  },
  thresholds: {
    // Tripwires: If p95 latency exceeds 1s or failure rate exceeds 5%, mark threshold violated
    http_req_duration: ['p(95)<1000'],
    http_req_failed: ['rate<0.05'],
  },
};

const BASE_URL = __ENV.API_BASE_URL || 'http://localhost/api/v1';
const TEST_EMAIL = __ENV.TEST_EMAIL || 'admin@ecom.local';
const TEST_PASSWORD = __ENV.TEST_PASSWORD || 'Admin@123456';

// Setup phase: runs ONCE before load starts to authenticate test user
export function setup() {
  const loginPayload = JSON.stringify({
    email: TEST_EMAIL,
    password: TEST_PASSWORD,
  });

  const res = http.post(`${BASE_URL}/auth/login`, loginPayload, {
    headers: { 'Content-Type': 'application/json' },
  });

  if (res.status === 200 || res.status === 201) {
    try {
      const data = JSON.parse(res.body);
      const token = data.data?.tokens?.accessToken || data.accessToken || data.tokens?.accessToken;
      return { token };
    } catch {
      return { token: null };
    }
  }

  return { token: null };
}

export default function (data) {
  // Mixed traffic model: 80% Catalog Browsing & Full-Text Search, 20% Orders / Cart
  const isCheckout = Math.random() < 0.2;

  if (isCheckout && data.token) {
    // -----------------------------------------------------------------------
    // WRITE PATH: Order Placement (Redis Lua Hold + PostgreSQL ACID Transaction)
    // -----------------------------------------------------------------------
    const orderPayload = JSON.stringify({
      addressId: 'addr_test_01',
      paymentMethod: 'ONLINE',
    });

    const orderRes = http.post(`${BASE_URL}/orders`, orderPayload, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${data.token}`,
        'Idempotency-Key': `k6-stress-${__VU}-${__ITER}-${Date.now()}`,
      },
    });

    orderDuration.add(orderRes.timings.duration);

    // Accept 201 (Created) or 400 (Expected domain rejection like Empty Cart or Out of Stock)
    const isOk = orderRes.status === 201 || orderRes.status === 400;
    successRate.add(isOk);

    if (orderRes.status >= 500) {
      saturationErrors.add(1);
    }

    check(orderRes, {
      'Order: status 201 or 400': (r) => r.status === 201 || r.status === 400,
      'Order: no 5xx breakdown': (r) => r.status < 500,
    });
  } else {
    // -----------------------------------------------------------------------
    // READ PATH: High-throughput Catalog Filtering & Full-Text Search
    // -----------------------------------------------------------------------
    const keywords = ['ao', 'quan', 'laptop', 'iphone', 'giay'];
    const search = keywords[Math.floor(Math.random() * keywords.length)];

    const catalogRes = http.get(`${BASE_URL}/catalog/products?search=${search}&limit=20&page=1`);
    catalogDuration.add(catalogRes.timings.duration);

    const isOk = catalogRes.status === 200;
    successRate.add(isOk);

    if (catalogRes.status >= 500) {
      saturationErrors.add(1);
    }

    check(catalogRes, {
      'Catalog: status 200': (r) => r.status === 200,
      'Catalog: no 5xx breakdown': (r) => r.status < 500,
    });
  }
}
