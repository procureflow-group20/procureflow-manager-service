// OFFLINE TESTS ONLY — answers like https://open.er-api.com/v6/latest/{CUR} with fixed rates, so the
// test suite can run without internet. Real deployments use the real API (FX_API_URL unset).
//   node dev/mock-fx.js   ->  FX_API_URL=http://localhost:4599/v6/latest
const http = require('http');

const EGP_PER = { USD: 50, EUR: 54, GBP: 63, SAR: 13.3, AED: 13.6, CNY: 6.9 };
http.createServer((req, res) => {
  const cur = req.url.split('/').pop().toUpperCase();
  const now = Math.floor(Date.now() / 1000);
  if (!EGP_PER[cur]) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"result":"error"}'); return; }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({
    result: 'success', base_code: cur, time_last_update_unix: now - 600, time_next_update_unix: now + 3600,
    rates: { [cur]: 1, EGP: EGP_PER[cur] },
  }));
}).listen(Number(process.env.MOCK_FX_PORT || 4599), () => console.log('mock FX API on :4599'));
