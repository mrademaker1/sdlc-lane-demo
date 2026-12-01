// serve.mjs: tiny static server for ./site, used by browser tests and local demos.
// Binds 127.0.0.1 ONLY (never 0.0.0.0). Port from env PORT, default 4173.
// Node built-ins only.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Folder to serve: ./site next to scripts/.
const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 4173;

// Content types for the file kinds the site uses.
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// Plain-text reply helper.
function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(body);
}

const server = createServer(async (req, res) => {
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

    // Resolve and make sure the result stays inside site/ (blocks ../ traversal).
    const target = resolve(SITE, '.' + sep + pathname);
    if (target !== SITE && !target.startsWith(SITE + sep)) return send(res, 403, 'Forbidden');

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

// Listen on loopback only and print the URL.
server.listen(PORT, HOST, () => {
  console.log(`Serving ${SITE} at http://${HOST}:${PORT}/`);
});
