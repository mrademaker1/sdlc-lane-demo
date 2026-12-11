// serve.mjs: tiny static server, used by browser tests and local demos.
// Usage: node scripts/serve.mjs [root] [port]
//   root: folder to serve, relative to the repo root. Default "site".
//         Allowlist only: "site" or "live-view". Anything else exits 1, so
//         .git, .claude or node_modules can never be served.
//   port: default env PORT, else 4173.
// Binds 127.0.0.1 ONLY (never 0.0.0.0). Answers only Host 127.0.0.1:<port> or localhost:<port>.
// Node built-ins only.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { statSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveRequest } from './serve-paths.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';

// Print a short error (no stack trace) and stop.
function fail(message) {
  console.error(`serve: ${message}`);
  process.exit(1);
}

// Folder to serve: first CLI arg. Only the allowlisted folders can be served.
const ROOTS = ['site', 'live-view'];
const rootArg = process.argv[2] || 'site';
if (!ROOTS.includes(rootArg)) fail(`root must be one of: ${ROOTS.join(', ')}`);
const SITE = resolve(REPO, rootArg);
let rootIsDir = false;
try {
  rootIsDir = statSync(SITE).isDirectory();
} catch {
  // missing path: rootIsDir stays false
}
if (!rootIsDir) fail('root is not a folder');

// Port: second CLI arg, else env PORT, else 4173. A bad CLI port is an error.
let PORT = Number(process.env.PORT) || 4173;
if (process.argv[3] !== undefined) {
  PORT = Number(process.argv[3]);
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) fail('port must be a whole number 1 to 65535');
}

// Content types for the file kinds the site uses.
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jsonl': 'application/x-ndjson; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// Plain-text reply helper.
function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(body);
}

// Only answer requests addressed to this machine by its loopback name. This blocks DNS
// rebinding: a web page on another site cannot read these files through a hostname that
// it points at 127.0.0.1, because the browser would send that hostname as the Host.
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

const server = createServer(async (req, res) => {
  if (!ALLOWED_HOSTS.has(String(req.headers.host ?? '').toLowerCase())) return send(res, 403, 'Forbidden');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  try {
    // Decode the URL path, drop the query string. Bad encoding -> 400.
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, `http://${HOST}`).pathname);
    } catch {
      return send(res, 400, 'Bad request');
    }
    if (pathname.includes('\0')) return send(res, 400, 'Bad request');
    if (pathname.endsWith('/')) pathname += 'index.html';

    // Resolve via the path rules: inside the served root (403 on ../ traversal), or a spec mount.
    const hit = resolveRequest(rootArg, pathname);
    if (hit.status === 403) return send(res, 403, 'Forbidden');
    if (hit.status) return send(res, 404, 'Not found');
    const target = hit.file;

    const info = await stat(target);
    if (!info.isFile()) return send(res, 404, 'Not found');
    const body = await readFile(target);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(target).toLowerCase()] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    send(res, 404, 'Not found'); // no internal paths or stack traces in replies
  }
});

// A start-up failure prints one short line and exits 1, never a Node error trace.
// The usual cause: an earlier server on the same port is still running.
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') fail(`port ${PORT} is already in use (is this server already running in another terminal?)`);
  fail(`could not start (${err.code || 'unknown error'})`);
});

// Listen on loopback only and print the URL. Print the short folder name, not the full
// path, so no home-folder path shows on a shared screen.
server.listen(PORT, HOST, () => {
  console.log(`Serving ${rootArg}/ at http://${HOST}:${PORT}/`);
});
