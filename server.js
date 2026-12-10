// 我的占卜小屋 — static files + a tiny sync store.
// Data for each sync code lives in DATA_DIR/<sha256(code)>.json (a Railway volume in production).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, 'app');
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PORT = process.env.PORT || 3000;
fs.mkdirSync(DATA, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const send = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra }); res.end(body);
};

// naive per-IP rate limit: 300 API calls per 10 minutes
const hits = new Map();
const limited = ip => { const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 600000); h.push(now); hits.set(ip, h); return h.length > 300; };
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 600000)) hits.delete(k); }, 600000).unref();

const fileFor = code => path.join(DATA, crypto.createHash('sha256').update('divi:' + code).digest('hex') + '.json');

async function api(req, res) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (limited(ip)) return send(res, 429, '{"error":"too many requests"}');
  const code = String(req.headers['x-sync-code'] || '');
  if (code.length < 6 || code.length > 128) return send(res, 400, '{"error":"sync code must be 6-128 characters"}');
  const f = fileFor(code);
  if (req.method === 'GET') {
    try { return send(res, 200, fs.readFileSync(f)); } catch (e) { return send(res, 200, '{"rev":0,"data":null}'); }
  }
  if (req.method === 'PUT') {
    let body = '', size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > 2e6) return send(res, 413, '{"error":"too large"}'); body += chunk; }
    let data; try { data = JSON.parse(body).data; } catch (e) { return send(res, 400, '{"error":"bad json"}'); }
    if (!data || typeof data !== 'object') return send(res, 400, '{"error":"no data"}');
    let rev = 0; try { rev = JSON.parse(fs.readFileSync(f)).rev || 0; } catch (e) {}
    const out = JSON.stringify({ rev: rev + 1, at: Date.now(), data });
    fs.writeFileSync(f + '.tmp', out); fs.renameSync(f + '.tmp', f);
    return send(res, 200, JSON.stringify({ rev: rev + 1 }));
  }
  send(res, 405, '{"error":"method"}');
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/sync') return api(req, res).catch(() => send(res, 500, '{"error":"server"}'));
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method', 'text/plain');
  let p = decodeURIComponent(url.pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.normalize(path.join(ROOT, p));
  if (!f.startsWith(ROOT + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
  fs.readFile(f, (err, buf) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    const ext = path.extname(f);
    send(res, 200, req.method === 'HEAD' ? '' : buf, MIME[ext] || 'application/octet-stream', { 'Cache-Control': ext === '.html' || ext === '.webmanifest' ? 'no-cache' : 'public, max-age=3600' });
  });
}).listen(PORT, '0.0.0.0', () => console.log('listening on ' + PORT + ', data in ' + DATA));
