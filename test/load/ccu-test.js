import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const reqDuration = new Trend('req_duration', true);
const successRate = new Rate('success_rate');

export const options = {
  stages: [
    { duration: '15s', target: 1500 },  // 1,500 CCU
    { duration: '20s', target: 3500 },  // 3,500 CCU
    { duration: '25s', target: 5000 },  // 5,000 CCU (Target Level 1)
    { duration: '10s', target: 0 },     // Ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<2500'],
    http_req_failed: ['rate<0.02'],
  },
};

const BASE_URL = 'http://localhost/api/v1';
const keywords = ['ao', 'quan', 'laptop', 'iphone', 'giay'];

export default function () {
  const search = keywords[Math.floor(Math.random() * keywords.length)];
  const res = http.get(`${BASE_URL}/catalog/products?search=${search}&limit=20&page=1`, {
    headers: { 'Connection': 'keep-alive' },
  });
  
  reqDuration.add(res.timings.duration);
  const isOk = res.status === 200;
  successRate.add(isOk);

  check(res, {
    'status is 200': (r) => r.status === 200,
  });

  sleep(0.1); // 100ms think time between user actions
}
