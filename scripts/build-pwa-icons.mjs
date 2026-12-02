#!/usr/bin/env node
/**
 * scripts/build-pwa-icons.mjs
 * Generates antialiased 192x192, 512x512 (any & maskable), and 180x180 PNG PWA icons
 * for both Client (Emerald/Gold Pin) and Master (Obsidian/Gold Pin) using headless Chrome.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];

function findBrowser() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Chrome/Edge executable not found for PNG icon generation');
}

function buildHtml(size, { maskable = false, isMaster = false } = {}) {
  const accentA = isMaster ? '#F59E0B' : '#10B981';
  const accentB = isMaster ? '#FBBF24' : '#38BDF8';
  const padPct = maskable ? '18%' : '6%';
  const bg = maskable
    ? `radial-gradient(circle at 26% 18%, ${accentA}44, transparent 58%), radial-gradient(circle at 82% 88%, ${accentB}33, transparent 55%), linear-gradient(155deg, #0b1324 0%, #05070c 100%)`
    : 'transparent';
  const rxStyle = maskable ? '' : 'border-radius:24%;box-shadow:inset 0 2px 0 rgba(255,255,255,0.22);background:radial-gradient(circle at 28% 18%, ' + accentA + '30, transparent 60%), linear-gradient(155deg, #0e172a 0%, #060911 100%);border:2px solid rgba(255,255,255,0.14);';

  return `<!doctype html><html><body style="margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:${bg};display:grid;place-items:center;">
  <div style="width:100%;height:100%;box-sizing:border-box;padding:${padPct};display:grid;place-items:center;${rxStyle}">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="100%" height="100%">
      <defs>
        <linearGradient id="pinBody" x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stop-color="#FDE68A" />
          <stop offset="28%" stop-color="#F59E0B" />
          <stop offset="70%" stop-color="#D97706" />
          <stop offset="100%" stop-color="#92400E" />
        </linearGradient>
        <linearGradient id="rimRing" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${accentA}" />
          <stop offset="100%" stop-color="${accentB}" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="29" fill="none" stroke="url(#rimRing)" stroke-width="2.2" opacity="0.55" />
      <path d="M32 6C20.5 6 11.2 15.3 11.2 26.8C11.2 37.8 21.3 47.4 32 58C42.7 47.4 52.8 37.8 52.8 26.8C52.8 15.3 43.5 6 32 6Z" fill="url(#pinBody)" stroke="#FEF3C7" stroke-opacity="0.45" stroke-width="1.2" />
      <path d="M39.2 19.6C37.9 17.2 35.3 16.1 32 16.1C27.5 16.1 24.4 18.3 24.4 21.5C24.4 24.8 27.4 26.1 32 27C36.6 27.9 39.8 29.3 39.8 32.6C39.8 35.9 36.5 38.2 32 38.2C28.4 38.2 25.6 36.9 24.2 34.4" fill="none" stroke="#FFFFFF" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </div></body></html>`;
}

async function renderPng(browser, html, size, outPath) {
  const tmpHtml = path.join(os.tmpdir(), `pwa_icon_${Date.now()}_${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmpHtml, html, 'utf8');
  try {
    await execFileAsync(browser, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--default-background-color=00000000',
      `--window-size=${size},${size}`,
      `--screenshot=${outPath}`,
      `file:///${tmpHtml.replace(/\\/g, '/')}`
    ], { timeout: 20000 });
  } finally {
    try { fs.unlinkSync(tmpHtml); } catch (_) {}
  }
}

async function main() {
  const browser = findBrowser();
  const specs = [
    { file: 'icon-192.png', size: 192, maskable: false },
    { file: 'icon-512.png', size: 512, maskable: false },
    { file: 'icon-maskable-512.png', size: 512, maskable: true },
    { file: 'apple-touch-icon-180.png', size: 180, maskable: true }
  ];

  for (const edition of ['client', 'master']) {
    const outDir = path.join(ROOT, edition, 'public', 'icons');
    fs.mkdirSync(outDir, { recursive: true });
    for (const s of specs) {
      const outPath = path.join(outDir, s.file);
      await renderPng(browser, buildHtml(s.size, { maskable: s.maskable, isMaster: edition === 'master' }), s.size, outPath);
      const bytes = fs.statSync(outPath).size;
      console.log(`[pwa-icons] Generated ${path.relative(ROOT, outPath)} (${bytes} bytes)`);
    }
  }
}

main().catch((err) => {
  console.error('[pwa-icons] ERROR:', err);
  process.exit(1);
});
