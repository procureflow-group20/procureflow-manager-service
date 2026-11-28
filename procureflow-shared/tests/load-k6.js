// Load test with Grafana k6 (Lab 8):  k6 run -e BASE_URL=<api url> -e PASSWORD=<seed password> tests/load-k6.js
// 20 virtual users for 1 minute: finance dashboard + employee list, the two busiest read paths.
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [{ duration: '15s', target: 20 }, { duration: '30s', target: 20 }, { duration: '15s', target: 0 }],
  thresholds: { http_req_failed: ['rate<0.02'], http_req_duration: ['p(95)<1500'] },
};
const BASE = __ENV.BASE_URL || 'http://localhost:8080';

export function setup() {
  const login = (email) => http.post(`${BASE}/api/auth/login`, JSON.stringify({ email, password: __ENV.PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } }).json('token');
  return { emp: login('ahmed@procureflow.test'), fin: login('finance@procureflow.test') };
}

export default function (t) {
  const a = http.get(`${BASE}/api/requests`, { headers: { Authorization: `Bearer ${t.emp}` } });
  check(a, { 'employee list 200': (r) => r.status === 200 });
  const b = http.get(`${BASE}/api/finance/dashboard`, { headers: { Authorization: `Bearer ${t.fin}` } });
  check(b, { 'finance dashboard 200': (r) => r.status === 200 });
  sleep(1);
}
