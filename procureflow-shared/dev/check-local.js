#!/usr/bin/env node
// LOCAL DEVELOPMENT ONLY. Health check for the locally running app.
//   npm run local:check
// Optional login test:  set PF_PASSWORD=<demo password>   (then it tries it.manager@procureflow.test)
const http = require('http');

const BASE_PORT = Number(process.env.GATEWAY_PORT || 8080);

function request(method, urlPath, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({
      host: '127.0.0.1', port: BASE_PORT, path: urlPath, method, timeout: 5000,
      headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {},
    }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* not json */ } resolve({ status: res.statusCode, json }); });
    });
    req.on('error', () => resolve({ status: 0 }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0 }); });
    if (data) req.write(data);
    req.end();
  });
}

(async () => {
  let bad = 0;
  const line = (name, ok, note) => { if (!ok) bad += 1; console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${note ? ` - ${note}` : ''}`); };

  console.log(`Checking http://localhost:${BASE_PORT} ...`);
  const home = await request('GET', '/');
  line('website (gateway)', home.status === 200, home.status ? `HTTP ${home.status}` : 'not reachable - is start-local.bat running?');
  for (const name of ['auth', 'requests', 'manager', 'finance']) {
    const r = await request('GET', `/api/${name}/health`);
    const note = r.status === 502 ? 'gateway is up but the service is not running' : (r.status ? `HTTP ${r.status}` : 'no answer');
    line(`${name}-service`, r.status === 200, r.status === 200 ? undefined : note);
  }
  if (process.env.PF_PASSWORD) {
    const r = await request('POST', '/api/auth/login', { email: 'it.manager@procureflow.test', password: process.env.PF_PASSWORD });
    const code = r.json && r.json.error && r.json.error.code;
    line('login (it.manager@procureflow.test)', r.status === 200 && Boolean(r.json && r.json.token), r.status === 200 ? 'token issued' : `HTTP ${r.status}${code ? ` ${code}` : ''}`);
  } else {
    console.log('  (skipped login test: set PF_PASSWORD to the demo password to include it)');
  }
  console.log(bad ? `\n${bad} check(s) failed.` : '\nEverything responded correctly.');
  process.exit(bad ? 1 : 0);
})();
