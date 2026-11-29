#!/usr/bin/env node
'use strict';

/**
 * Purges polluted/stale leads & folders for specified queries and clears all cached geo/OSM/learned stores.
 * Usage: node scripts/purge-query-leads.cjs "business schools"
 */

const fs = require('fs');
const path = require('path');

const queries = process.argv.slice(2).length ? process.argv.slice(2) : ['business schools'];
const store = require('../server/src/store');
const folderStore = require('../server/src/folderStore');
const { clearOsmCache } = require('../server/src/engines/osmPoi');
const { clearDynamicZoneCache } = require('../server/src/geo/dynamicZones');
const { clearLearnedCategories } = require('../server/src/taxonomy/adaptiveLearner');

let totalRemovedLeads = 0;
let totalRemovedFolders = 0;

for (const q of queries) {
  const leadRes = store.purgeLeadsByQuery(q);
  const fRemoved = folderStore.purgeFoldersByQuery(q);
  totalRemovedLeads += leadRes.removedCount;
  totalRemovedFolders += fRemoved;
  console.log(`[purge] Query="${q}": removed ${leadRes.removedCount} leads, ${fRemoved} folders.`);
}

clearOsmCache();
clearDynamicZoneCache();
clearLearnedCategories();

// Clean lingering temporary journal files if any
const dbDir = path.resolve(__dirname, '../server/db');
if (fs.existsSync(dbDir)) {
  for (const name of fs.readdirSync(dbDir)) {
    if (name.endsWith('.tmp') || name === 'geo_cache.json' || name === 'master_geo_cache.json') {
      try { fs.unlinkSync(path.join(dbDir, name)); } catch (_) {}
    }
  }
}

console.log(`[purge] Done. Total removed leads=${totalRemovedLeads}, folders=${totalRemovedFolders}. All OSM/Geo/Learned caches cleared.`);
