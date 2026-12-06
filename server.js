// Tiny dependency-free server: serves ./public, and reads/writes data/timeline.json.
// `npm start` runs it and opens the page in your default browser (set NO_OPEN=1 to skip).
import http from 'node:http';
import { readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, exec } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(root, 'public');
const dataFile = path.join(root, 'data', 'timeline.json');
const PORT = Number(process.env.PORT) || 5173;
const HOST = '127.0.0.1';
const MAX_BODY = 1024 * 1024;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const isIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

function validTimeline(t) {
  return (
    t && isIso(t.start) && isIso(t.end) &&
    Array.isArray(t.gates) && t.gates.every((g) => g && typeof g.id === 'string' && isIso(g.date)) &&
    Array.isArray(t.teams)
  );
}

async function api(req, res) {
  // Only accept requests addressed to this server (blocks DNS-rebinding from other sites).
  const host = req.headers.host || '';
  if (host !== `localhost:${PORT}` && host !== `${HOST}:${PORT}`) return send(res, 403, 'forbidden');

  if (req.method === 'GET') {
    try {
      return send(res, 200, await readFile(dataFile), TYPES['.json']);
    } catch {
      return send(res, 404, 'no data file');
    }
  }
  if (req.method === 'PUT') {
    // Requiring application/json forces a CORS preflight for cross-origin callers.
    if (!(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, 'json only');
    try {
      const body = JSON.parse(await readBody(req));
      if (!validTimeline(body)) return send(res, 400, 'invalid timeline');
      const tmp = `${dataFile}.tmp`;
      await writeFile(tmp, JSON.stringify(body, null, 2) + '\n');
      await rename(tmp, dataFile);
      return send(res, 200, '{"ok":true}', TYPES['.json']);
    } catch {
      return send(res, 400, 'bad request');
    }
  }
  return send(res, 405, 'method not allowed');
}

async function serveStatic(req, res) {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return send(res, 400, 'bad url');
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(pub, '.' + path.normalize('/' + rel));
  if (!file.startsWith(pub + path.sep)) return send(res, 403, 'forbidden');
  try {
    send(res, 200, await readFile(file), TYPES[path.extname(file)] || 'application/octet-stream');
  } catch {
    send(res, 404, 'not found');
  }
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/api/timeline') return api(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
  return serveStatic(req, res);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`Port ${PORT} is busy. Try: PORT=5174 npm start`);
  else console.error(err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const url = `http://localhost:${PORT}/`;
  console.log(`Timeline Manager running at ${url}  (Ctrl+C to stop)`);
  if (process.env.NO_OPEN) return;
  if (process.platform === 'win32') exec(`start "" "${url}"`);
  else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], () => {});
});
