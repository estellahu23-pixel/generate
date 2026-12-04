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

http.createServer((req, res) => {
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
}).listen(port, '0.0.0.0', () => console.log(`Poker trainer on :${port}`));
