'use strict';

try {
  require('dotenv').config();
  require('dotenv').config({ path: require('path').join(__dirname, '.env'), override: false });
} catch (_) { /* dotenv optional */ }

/**
 * server/index.js
 * Clean-slate entrypoint. Delegates directly to server/server.js.
 *
 * Process-level safety net: a single misbehaving engine callback, a rejected
 * promise in a third-party library, or a transient socket error must never take
 * down a live sweep (and with it every connected SSE client).
 */

const app = require('./server');
const PORT = process.env.PORT || 5002;

let fatalCount = 0;

process.on('unhandledRejection', (reason) => {
  fatalCount += 1;
  const msg = reason && reason.stack ? reason.stack : String(reason);
  console.error(`[Guard] unhandledRejection #${fatalCount}:`, msg);
});

process.on('uncaughtException', (err) => {
  fatalCount += 1;
  const msg = err && err.stack ? err.stack : String(err);
  console.error(`[Guard] uncaughtException #${fatalCount}:`, msg);
  // Hard-exit only on genuinely unrecoverable states; everything else keeps serving.
  if (err && (err.code === 'EADDRINUSE' || err.code === 'ERR_OUT_OF_MEMORY')) {
    process.exit(1);
  }
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[CleanServer] Polyglot Ultra-Low RAM Server running on http://localhost:${PORT}`);
  console.log(`[CleanServer] Memory footprint: ${Math.round(process.memoryUsage().rss / (1024 * 1024))} MB RAM`);
  if (typeof app.ensureSidecarRunning === 'function') {
    app.ensureSidecarRunning();
  }
});

server.on('clientError', (err, socket) => {
  if (socket.writable && !socket.destroyed) {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  } else {
    socket.destroy();
  }
});

module.exports = server;
