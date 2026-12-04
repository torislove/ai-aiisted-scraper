'use strict';

/**
 * scripts/start-local-engine.js
 * Spawns the isolated local-engine/ System-RAM compute worker (port 5055) with
 * dynamic 6 GB to 10 GB V8 Heap (--max-old-space-size). Strictly localhost only.
 */

const path = require('path');
const { spawn } = require('child_process');
const { computeLocalHeapMb } = require('../local-engine/hardwareProfile');
const { freePorts } = require('./free-port');

async function main() {
  const port = Number(process.env.LOCAL_ENGINE_PORT || 5055);
  await freePorts([port]);
  const heapMb = computeLocalHeapMb();
  const entry = path.resolve(__dirname, '../local-engine/index.js');

  console.log(`[start-local-engine] Launching isolated System-RAM worker on :${port} with ${(heapMb / 1024).toFixed(0)} GB V8 Heap...`);
  const child = spawn(process.execPath, ['--expose-gc', `--max-old-space-size=${heapMb}`, entry], {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit',
    shell: false,
    windowsHide: true,
    env: {
      ...process.env,
      LOCAL_ENGINE_PORT: String(port),
      LOCAL_ENGINE_HEAP_MB: String(heapMb),
      LOCAL_TURBO_RAM: '1'
    }
  });
  child.on('exit', (code) => process.exit(code ?? 0));
}

main().catch((err) => {
  console.error('[start-local-engine] Error:', err);
  process.exit(1);
});
