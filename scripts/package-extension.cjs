#!/usr/bin/env node
'use strict';

/**
 * package-extension.cjs — Automated Multi-Store Cross-Browser Extension Packager
 * ==============================================================================
 * Builds ready-to-upload .zip distribution archives for:
 *   1. Google Chrome Web Store ($5 one-time developer registration)
 *   2. Microsoft Edge Add-ons (Free Microsoft Partner Center registration)
 *   3. Mozilla Firefox Add-ons / AMO (Free registration or self-hosted signed .xpi)
 * ==============================================================================
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const EXT_SRC = path.join(ROOT, 'extension');
const OUT_DIR = path.join(ROOT, 'dist', 'extensions');
const TMP_DIR = path.join(ROOT, 'dist', '.tmp-ext-build');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function cleanDir(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFilesFlat(dir, prefix = '') {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (fs.statSync(full).isDirectory()) out.push(...collectFilesFlat(full, rel));
    else out.push({ name: rel.replace(/\\/g, '/'), data: fs.readFileSync(full) });
  }
  return out;
}

function createZip(sourceDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  ensureDir(path.dirname(zipPath));

  // Standard ZIP archive with clean root-relative entry names (no "./" prefix that fails AMO)
  const entries = collectFilesFlat(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = entry.data;
    const compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }
  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  fs.writeFileSync(zipPath, Buffer.concat([...localParts, cdBuf, eocd]));

  const stat = fs.statSync(zipPath);
  return (stat.size / 1024).toFixed(1);
}

function copyExtensionFiltered(src, dest) {
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (
      entry.name.endsWith('.bak') || entry.name.endsWith('.tmp') ||
      entry.name === 'manifest.firefox.json' || entry.name === 'STORE-LISTING.md' || entry.name === 'HOW-TO-INSTALL.txt'
    ) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyExtensionFiltered(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function main() {
  console.log('====================================================');
  console.log('   CROSS-BROWSER EXTENSION MULTI-STORE PACKAGER     ');
  console.log('====================================================\n');

  ensureDir(OUT_DIR);
  cleanDir(TMP_DIR);
  ensureDir(TMP_DIR);

  const manifestRaw = fs.readFileSync(path.join(EXT_SRC, 'manifest.json'), 'utf8');
  const baseManifest = JSON.parse(manifestRaw);
  const version = baseManifest.version || '1.3.0';

  // Store Schema Validation Checks
  if (baseManifest.description && baseManifest.description.length > 132) {
    throw new Error(`Manifest description length (${baseManifest.description.length}) exceeds 132 characters limit!`);
  }
  if (baseManifest.name && baseManifest.name.length > 45) {
    throw new Error(`Manifest name length (${baseManifest.name.length}) exceeds 45 characters limit!`);
  }

  console.log(`Source Extension Version: v${version}`);
  console.log(`Manifest Description Length: ${baseManifest.description.length}/132 chars (Valid ✓)`);
  console.log(`Manifest Version: MV${baseManifest.manifest_version}\n`);

  // 1. Google Chrome Web Store Build
  console.log('[1/3] Packaging Google Chrome Web Store build...');
  const chromeTmp = path.join(TMP_DIR, 'chrome');
  copyExtensionFiltered(EXT_SRC, chromeTmp);
  const chromeZip = path.join(OUT_DIR, `scraper-ram-turbo-chrome-v${version}.zip`);
  const chromeLatest = path.join(OUT_DIR, 'scraper-ram-turbo-chrome.zip');
  const chromeKb = createZip(chromeTmp, chromeZip);
  fs.copyFileSync(chromeZip, chromeLatest);
  console.log(`  ✓ Built: ${path.basename(chromeZip)} (${chromeKb} KB)`);

  // 2. Microsoft Edge Add-ons Build
  console.log('\n[2/3] Packaging Microsoft Edge Add-ons build...');
  const edgeTmp = path.join(TMP_DIR, 'edge');
  copyExtensionFiltered(EXT_SRC, edgeTmp);
  const edgeZip = path.join(OUT_DIR, `scraper-ram-turbo-edge-v${version}.zip`);
  const edgeLatest = path.join(OUT_DIR, 'scraper-ram-turbo-edge.zip');
  const edgeKb = createZip(edgeTmp, edgeZip);
  fs.copyFileSync(edgeZip, edgeLatest);
  console.log(`  ✓ Built: ${path.basename(edgeZip)} (${edgeKb} KB)`);

  // 3. Mozilla Firefox Add-ons (AMO) Build
  console.log('\n[3/3] Packaging Mozilla Firefox (AMO) build...');
  const firefoxTmp = path.join(TMP_DIR, 'firefox');
  copyExtensionFiltered(EXT_SRC, firefoxTmp);
  const ffManifestPath = path.join(firefoxTmp, 'manifest.json');
  const ffSource = path.join(EXT_SRC, 'manifest.firefox.json');
  const ffManifest = JSON.parse(fs.readFileSync(fs.existsSync(ffSource) ? ffSource : ffManifestPath, 'utf8'));
  const firefoxVersion = ffManifest.version || version || '3.3.1';
  ffManifest.version = firefoxVersion;
  ffManifest.browser_specific_settings = ffManifest.browser_specific_settings || {
    gecko: {
      id: 'scraper-ram-turbo@scraper.co.in',
      strict_min_version: '142.0',
      data_collection_permissions: { required: ['websiteContent'], optional: ['technicalAndInteraction'] }
    }
  };
  if (Array.isArray(ffManifest.permissions)) {
    ffManifest.permissions = ffManifest.permissions.filter((p) => !['offscreen', 'system.memory', 'system.cpu'].includes(p));
  }
  if (ffManifest.background) {
    delete ffManifest.background.service_worker;
    ffManifest.background.scripts = ['background.js'];
  }
  fs.writeFileSync(ffManifestPath, JSON.stringify(ffManifest, null, 2), 'utf8');
  for (const name of ['offscreen.html', 'offscreen.js']) {
    const stale = path.join(firefoxTmp, name);
    if (fs.existsSync(stale)) fs.unlinkSync(stale);
  }

  const firefoxZip = path.join(OUT_DIR, `scraper-ram-turbo-firefox-v${firefoxVersion}.zip`);
  const firefoxLatest = path.join(OUT_DIR, 'scraper-ram-turbo-firefox.zip');
  const firefoxKb = createZip(firefoxTmp, firefoxZip);
  fs.copyFileSync(firefoxZip, firefoxLatest);
  console.log(`  ✓ Built: ${path.basename(firefoxZip)} (${firefoxKb} KB)`);

  // Cleanup temp files
  cleanDir(TMP_DIR);

  console.log('\n====================================================');
  console.log('   ALL 3 STORE PACKAGES SUCCESSFULLY CREATED:');
  console.log(`   Location: ${OUT_DIR}`);
  console.log('   1. scraper-ram-turbo-chrome.zip');
  console.log('   2. scraper-ram-turbo-edge.zip');
  console.log('   3. scraper-ram-turbo-firefox.zip');
  console.log('====================================================\n');
}

main();
