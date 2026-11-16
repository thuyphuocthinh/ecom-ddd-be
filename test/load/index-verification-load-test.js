import http from 'k6/http';
import { check, sleep } from 'k6';

// ---------------------------------------------------------------------------
// Index Verification Load Test
// Runs concurrent traffic across Product, Sku, SkuStock, User, Order, OrderItem
// to generate statistics for pg_stat_user_tables.
// ---------------------------------------------------------------------------

const users = JSON.parse(open('./flash-sale-users.json'));

const slugs = [
  'ao-thun-cotton-co-tron',
  'dien-thoai-iphone-15',
  'dien-thoai-samsung-galaxy-s24',
  'dong-ho-thong-minh-nhap',
  'laptop-dell-xps-13',
  'laptop-macbook-pro-14',
  'san-pham-00001',
  'san-pham-00002',
  'san-pham-00003',
  'san-pham-00004',
];

export const options = {
  stages: [
    { duration: '5s', target: 20 },   // Ramp up to 20 VUs
    { duration: '20s', target: 30 },  // Maintain 30 VUs
    { duration: '5s', target: 0 },    // Ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
  },
};

const BASE_URL = __ENV.API_BASE_URL || 'http://localhost/api/v1';

export default function () {
  const vuIndex = (__VU - 1) % users.length;
  const user = users[vuIndex];
  const authHeader = {
    headers: {
      'Authorization': `Bearer ${user.token}`,
      'Connection': 'keep-alive',
    },
  };

  const action = Math.random();

  if (action < 0.30) {
    // 1. Catalog Price DESC / ASC (Product_status_minPrice_id_idx)
    const sort = Math.random() < 0.5 ? 'price_desc' : 'price_asc';
    const page = Math.floor(Math.random() * 5) + 1;
    const res = http.get(`${BASE_URL}/catalog/products?sort=${sort}&limit=20&page=${page}`);
    check(res, { 'Catalog sort 200': (r) => r.status === 200 });
  } else if (action < 0.55) {
    // 2. Product Detail by Slug (Product, Sku, SkuStock)
    const slug = slugs[Math.floor(Math.random() * slugs.length)];
    const res = http.get(`${BASE_URL}/catalog/products/${slug}`);
    check(res, { 'Product detail 200': (r) => r.status === 200 });
  } else if (action < 0.75) {
    // 3. User Profile (User table)
    const res = http.get(`${BASE_URL}/users/me`, authHeader);
    check(res, { 'User profile 200': (r) => r.status === 200 });
  } else {
    // 4. User Orders (Order, OrderItem)
    const res = http.get(`${BASE_URL}/orders`, authHeader);
    check(res, { 'User orders 200': (r) => r.status === 200 });
  }

  sleep(0.05); // 50ms think time
}
