'use strict';

/**
 * Billing App — Embedded Loopback Static Server (Electron Desktop Phase 1)
 *
 * - Binds strictly to 127.0.0.1 (never exposed to LAN).
 * - Uses a fixed preferred port (32145) so the browser origin stays stable across restarts,
 *   preserving Firebase Auth persistence and IndexedDB offline snapshots.
 * - Serves the existing Vite production bundle from ../dist without modifying any web files.
 * - Safely bypasses the PWA Service Worker (/sw.js) ONLY in Desktop mode by returning a
 *   self-unregistering no-op worker, while keeping the Web PWA Service Worker untouched.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const PREFERRED_PORT = Number(process.env.MY_ERP_DESKTOP_PORT || 32145);
const LOOPBACK_HOST = '127.0.0.1';

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
});

const DESKTOP_NOOP_SW_SCRIPT = `// Billing App Desktop Mode — PWA Service Worker safely bypassed.
// Web PWA continues to use public/sw.js unchanged.
self.addEventListener('install', function () {
  self.skipWaiting();
});
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.registration.unregister(); })
      .then(function () { return self.clients.claim(); })
      .catch(function () {})
  );
});
`;

/**
 * Safely resolves a URL pathname inside distDir, preventing directory traversal.
 * @param {string} distDir
 * @param {string} requestPathname
 * @returns {string | null}
 */
function resolveSafeFilePath(distDir, requestPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPathname);
  } catch {
    return null;
  }
  const normalized = path.posix.normalize('/' + decoded).replace(/^\/+/, '');
  const resolved = path.resolve(distDir, normalized);
  const rootWithSep = distDir.endsWith(path.sep) ? distDir : distDir + path.sep;
  if (resolved !== distDir && !resolved.startsWith(rootWithSep)) {
    return null;
  }
  return resolved;
}

/**
 * Starts the loopback HTTP server on 127.0.0.1.
 * @param {{ distDir: string, appVersion?: string }} options
 * @returns {Promise<{ server: import('node:http').Server, url: string, port: number, close: () => Promise<void> }>}
 */
function startDesktopLocalServer(options) {
  const staticDistDir = path.resolve(options.distDir);
  const getDistDir =
    typeof options.getDistDir === 'function'
      ? () => path.resolve(options.getDistDir())
      : () => staticDistDir;
  const getRuntimeMeta =
    typeof options.getRuntimeMeta === 'function'
      ? options.getRuntimeMeta
      : () => ({
          appVersion: String(options.appVersion || '0.0.0'),
          buildNumber: String(options.buildNumber || ''),
          activeBundleMode: options.activeBundleMode === 'live-update' ? 'live-update' : 'packaged',
        });

  const initialIndexHtmlPath = path.join(getDistDir(), 'index.html');

  if (!fs.existsSync(initialIndexHtmlPath)) {
    return Promise.reject(
      new Error(
        `Built web bundle not found at "${initialIndexHtmlPath}". Run "npm run build" before starting Electron against dist/.`
      )
    );
  }

  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const method = (req.method || 'GET').toUpperCase();
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', `http://${LOOPBACK_HOST}`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    const pathname = parsedUrl.pathname;
    const distDir = getDistDir();
    const indexHtmlPath = path.join(distDir, 'index.html');

    // 1. Desktop loopback health check
    if (pathname === '/api/health') {
      const meta = getRuntimeMeta() || {};
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'billing-app-offline-desktop',
          runtime: 'electron-loopback',
          version: String(meta.appVersion || options.appVersion || '0.0.0'),
          buildNumber: String(meta.buildNumber || options.buildNumber || ''),
          activeBundleMode: meta.activeBundleMode === 'live-update' ? 'live-update' : 'packaged',
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    // 2. Safely bypass PWA Service Worker inside Electron Desktop
    if (pathname === '/sw.js' || pathname === '/service-worker.js') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Service-Worker-Allowed': '/',
      });
      res.end(DESKTOP_NOOP_SW_SCRIPT);
      return;
    }

    // 3. Only serve static GET/HEAD assets from active dist/
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Endpoint unavailable in desktop static shell.' }));
      return;
    }

    const candidate = resolveSafeFilePath(distDir, pathname === '/' ? '/index.html' : pathname);
    let targetFile = null;

    if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      targetFile = candidate;
    } else if (!path.extname(pathname)) {
      // Single-page application fallback
      targetFile = indexHtmlPath;
    }

    if (!targetFile) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(targetFile).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isHashedAsset = pathname.startsWith('/assets/') && ext !== '.html';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-store, no-cache, must-revalidate',
    });

    if (method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(targetFile);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal Server Error');
    });
    stream.pipe(res);
  });

  const listenOnPort = (port) =>
    new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({
          server,
          port: boundPort,
          url: `http://${LOOPBACK_HOST}:${boundPort}`,
          close: () =>
            new Promise((done) => {
              server.close(() => done());
            }),
        });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, LOOPBACK_HOST);
    });

  return listenOnPort(PREFERRED_PORT).catch((err) => {
    if (err && err.code === 'EADDRINUSE') {
      // Fallback to OS-assigned ephemeral loopback port if preferred port is occupied
      return listenOnPort(0);
    }
    throw err;
  });
}

module.exports = {
  startDesktopLocalServer,
  PREFERRED_PORT,
  LOOPBACK_HOST,
};
