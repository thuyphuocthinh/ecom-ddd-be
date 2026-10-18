import http from 'k6/http';
import { check, sleep } from 'k6';

// ---------------------------------------------------------------------------
// Quick Smoke Test: 20 seconds, 10 Virtual Users (VUs)
// Purpose: Verify Nginx Load Balancer is healthy and API endpoints respond.
// ---------------------------------------------------------------------------

export const options = {
  vus: 10,
  duration: '20s',
  thresholds: {
    http_req_duration: ['p(95)<300'], // 95% of requests must complete under 300ms
    http_req_failed: ['rate<0.01'],    // Error rate must be less than 1%
  },
};

const BASE_URL = __ENV.API_BASE_URL || 'http://localhost/api/v1';

export default function () {
  // 1. Check Gateway Health
  const healthRes = http.get('http://localhost/health');
  check(healthRes, {
    'Gateway Nginx is UP (200)': (r) => r.status === 200,
  });

  // 2. Read Catalog
  const catalogRes = http.get(`${BASE_URL}/catalog/products?limit=10&page=1`);
  check(catalogRes, {
    'Products catalog returns 200': (r) => r.status === 200,
  });

  // 3. Read Categories
  const catRes = http.get(`${BASE_URL}/catalog/categories`);
  check(catRes, {
    'Categories return 200': (r) => r.status === 200,
  });

  sleep(0.5);
}
