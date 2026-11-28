// LOCAL DEVELOPMENT ONLY — plays the role of API Gateway + the S3 website on one port, so the
// whole app runs on a laptop without Floci:   node dev/gateway.js   ->  http://localhost:8080
//   /api/auth/*      -> auth-service      localhost:3000
//   /api/requests/*  -> requests-service  localhost:3001
//   /api/manager/*   -> manager-service   localhost:3002
//   /api/finance/*, /api/vendors/*  -> finance-service localhost:3003
//   anything else    -> files in ../frontend
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.GATEWAY_PORT || 8080);
const ROUTES = [
  ['/api/auth', Number(process.env.AUTH_PORT || 3000)],
  ['/api/requests', Number(process.env.REQUESTS_PORT || 3001)],
  ['/api/manager', Number(process.env.MANAGER_PORT || 3002)],
  ['/api/finance', Number(process.env.FINANCE_PORT || 3003)],
  ['/api/vendors', Number(process.env.FINANCE_PORT || 3003)],
];
const WEB = path.join(__dirname, '..', 'frontend');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

http.createServer((req, res) => {
  const route = ROUTES.find(([prefix]) => req.url === prefix || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`));
  if (route) {
    const upstream = http.request({ host: '127.0.0.1', port: route[1], path: req.url, method: req.method, headers: req.headers }, (up) => {
      res.writeHead(up.statusCode, up.headers);
      up.pipe(res);
    });
    upstream.on('error', () => { res.writeHead(502, { 'content-type': 'application/json' }); res.end('{"error":{"code":"BAD_GATEWAY","message":"service not running"}}'); });
    req.pipe(upstream);
    return;
  }
  let file = decodeURIComponent(req.url.split('?')[0]);
  if (file === '/') file = '/index.html';
  const full = path.normalize(path.join(WEB, file));
  if (!full.startsWith(WEB)) { res.writeHead(403); res.end(); return; }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(full)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, () => console.log(`local gateway + website on http://localhost:${PORT}`));
