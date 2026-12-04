// Minimal static server for Railway (no dependencies). Serves ./dist on $PORT.
// Adds security headers, gzip, correct 404s and cache rules.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve('dist');
const port = Number(process.env.PORT) || 3000;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};
const compressible = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt']);

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  // Personal site: keep it out of search engines.
  'X-Robots-Tag': 'noindex, nofollow',
};

// Files are immutable for the life of the process (a deploy restarts it), so cache gzip output.
const gzipCache = new Map();
function gzipped(file) {
  let buf = gzipCache.get(file);
  if (!buf) {
    buf = zlib.gzipSync(fs.readFileSync(file), { level: 9 });
    gzipCache.set(file, buf);
  }
  return buf;
}

function send(req, res, status, file, extraHeaders = {}) {
  const ext = path.extname(file);
  const headers = { ...SECURITY_HEADERS, 'Content-Type': types[ext] || 'application/octet-stream', Vary: 'Accept-Encoding', ...extraHeaders };
  if (req.headers['x-forwarded-proto'] === 'https') headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  let body;
  if (compressible.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    body = gzipped(file);
    headers['Content-Encoding'] = 'gzip';
  } else {
    body = fs.readFileSync(file);
  }
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

// ---------- Sync storage ----------
// Each sync group is one encrypted blob, addressed by a hash the browser derives from the sync code.
// The server never sees the code or the content. Storage needs a persistent disk (a Railway volume).
const syncDir = process.env.SYNC_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '';
const SYNC_MAX = 20 * 1024 * 1024;
const hits = new Map(); // ip -> { n, t }

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function limited(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.t > 60_000) { hits.set(ip, { n: 1, t: now }); if (hits.size > 5000) hits.clear(); return false; }
  return ++h.n > 120;
}

function handleSync(req, res, id) {
  if (!/^[0-9a-f]{64}$/.test(id)) return json(res, 400, { error: 'bad-id' });
  if (!syncDir) return json(res, 503, { error: 'no-storage' });
  if (limited(req)) return json(res, 429, { error: 'too-many' });
  const file = path.join(syncDir, 'sync', `${id}.json`);
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

  if (req.method === 'GET') {
    const cur = read();
    return json(res, 200, cur ?? { rev: 0 });
  }
  if (req.method !== 'PUT') return json(res, 405, { error: 'method' });

  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > SYNC_MAX) { json(res, 413, { error: 'too-large' }); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    if (res.headersSent) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(res, 400, { error: 'bad-json' }); }
    if (typeof body?.blob !== 'string' || !Number.isInteger(body?.base)) return json(res, 400, { error: 'bad-body' });
    // Read, compare and write synchronously, so two uploads can't interleave.
    const cur = read();
    const rev = cur ? cur.rev : 0;
    if (body.base !== rev) return json(res, 409, { rev });
    const next = { rev: rev + 1, t: Date.now(), blob: body.blob };
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(next));
      fs.renameSync(`${file}.tmp`, file);
    } catch (e) {
      console.error('sync write failed', e);
      return json(res, 500, { error: 'write-failed' });
    }
    json(res, 200, { rev: next.rev, t: next.t });
  });
}

const server = http.createServer((req, res) => {
  const sync = /^\/api\/sync\/([^/]+)$/.exec((req.url || '').split('?')[0]);
  if (sync) return handleSync(req, res, sync[1]);
  if (req.url?.startsWith('/api/')) return json(res, 404, { error: 'not-found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...SECURITY_HEADERS, Allow: 'GET, HEAD' }).end();
    return;
  }
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400, SECURITY_HEADERS).end();
    return;
  }
  const file = path.join(root, urlPath);
  if (!file.startsWith(root)) {
    res.writeHead(403, SECURITY_HEADERS).end();
    return;
  }
  const exists = fs.existsSync(file) && fs.statSync(file).isFile();
  const index = path.join(root, 'index.html');

  if (exists) {
    // Only Vite's content-hashed files may be cached forever; everything else revalidates.
    const cache = urlPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    send(req, res, 200, file, { 'Cache-Control': cache });
  } else if (path.extname(urlPath)) {
    // A missing file (robots.txt, favicon, old asset) is a real 404, not the app page.
    res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : 'Not found');
  } else {
    // Extensionless paths are app routes: serve the app.
    send(req, res, 200, index, { 'Cache-Control': 'no-cache' });
  }
}).listen(port, '0.0.0.0', () => console.log(`Poker trainer on :${port}${syncDir ? `, sync storage in ${syncDir}` : ', sync disabled (no storage)'}`));

// Railway stops the old container with SIGTERM on every redeploy. Without a handler Node dies by the signal,
// which Railway reports as a crash. Stop taking connections, let open requests finish, then exit cleanly.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    console.log(`${sig} received, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
