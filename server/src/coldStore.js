'use strict';

/**
 * server/src/coldStore.js
 * Bounded SQLite cold-storage offload for evicted vendor leads.
 * Keeps Node V8 heap under control on 512 MB - 2 GB containers while preserving
 * instant primary-key / batch-ID hydration for deduplication, sessions, and exports.
 */

const fs = require('fs');
const path = require('path');

let BetterSqlite3 = null;
try {
  BetterSqlite3 = require('better-sqlite3');
} catch (_) {
  BetterSqlite3 = null;
}

function createColdStore(dbDir) {
  const sqliteFile = path.join(dbDir, 'vendors_cold.sqlite');
  let db = null;
  let stmtUpsert = null;
  let stmtGetById = null;
  let stmtDeleteById = null;
  let stmtCount = null;
  let stmtIterateAll = null;

  function ensureOpen() {
    if (db) return db;
    if (!BetterSqlite3) return null;
    try {
      if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
      db = new BetterSqlite3(sqliteFile);
      db.pragma('journal_mode = WAL');
      db.pragma('synchronous = NORMAL');
      db.pragma('busy_timeout = 3000');
      db.exec(`
        CREATE TABLE IF NOT EXISTS cold_leads (
          id TEXT PRIMARY KEY,
          place_id TEXT,
          city TEXT,
          data_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_cold_place_id ON cold_leads(place_id) WHERE place_id IS NOT NULL AND place_id != '';
        CREATE INDEX IF NOT EXISTS idx_cold_city ON cold_leads(city);
      `);
      stmtUpsert = db.prepare(`
        INSERT INTO cold_leads (id, place_id, city, data_json, updated_at)
        VALUES (@id, @placeId, @city, @dataJson, @updatedAt)
        ON CONFLICT(id) DO UPDATE SET
          place_id = excluded.place_id,
          city = excluded.city,
          data_json = excluded.data_json,
          updated_at = excluded.updated_at
      `);
      stmtGetById = db.prepare('SELECT data_json FROM cold_leads WHERE id = ?');
      stmtDeleteById = db.prepare('DELETE FROM cold_leads WHERE id = ?');
      stmtCount = db.prepare('SELECT COUNT(*) AS cnt FROM cold_leads');
      stmtIterateAll = db.prepare('SELECT id, data_json FROM cold_leads ORDER BY updated_at ASC');
      return db;
    } catch (_) {
      db = null;
      return null;
    }
  }

  function serializeRow(lead) {
    return {
      id: String(lead.id),
      placeId: String(lead.placeId || lead.place_id || '').trim(),
      city: String(lead.city || '').trim().toLowerCase(),
      dataJson: JSON.stringify(lead),
      updatedAt: Number(lead.updatedAt || lead.archivedAt || Date.now())
    };
  }

  function upsertMany(leads = []) {
    if (!Array.isArray(leads) || leads.length === 0) return 0;
    const handle = ensureOpen();
    if (!handle || !stmtUpsert) return 0;
    const runTx = handle.transaction((items) => {
      let saved = 0;
      for (const lead of items) {
        if (!lead || !lead.id) continue;
        stmtUpsert.run(serializeRow(lead));
        saved++;
      }
      return saved;
    });
    try {
      return runTx(leads);
    } catch (_) {
      return 0;
    }
  }

  function hasDbFile() {
    return Boolean(db) || fs.existsSync(sqliteFile);
  }

  function getById(id) {
    if (!id || !hasDbFile()) return null;
    const handle = ensureOpen();
    if (!handle || !stmtGetById) return null;
    try {
      const row = stmtGetById.get(String(id));
      if (!row || !row.data_json) return null;
      return JSON.parse(row.data_json);
    } catch (_) {
      return null;
    }
  }

  function getByIds(ids = []) {
    const out = new Map();
    const list = Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
    if (list.length === 0 || !hasDbFile()) return out;
    const handle = ensureOpen();
    if (!handle) return out;
    try {
      const CHUNK = 400;
      for (let i = 0; i < list.length; i += CHUNK) {
        const slice = list.slice(i, i + CHUNK);
        const placeholders = slice.map(() => '?').join(',');
        const rows = handle.prepare(`SELECT id, data_json FROM cold_leads WHERE id IN (${placeholders})`).all(...slice);
        for (const r of rows) {
          try {
            out.set(r.id, JSON.parse(r.data_json));
          } catch (_) { }
        }
      }
    } catch (_) { }
    return out;
  }

  function* iterateAll() {
    if (!hasDbFile()) return;
    const handle = ensureOpen();
    if (!handle || !stmtIterateAll) return;
    try {
      for (const row of stmtIterateAll.iterate()) {
        try {
          yield JSON.parse(row.data_json);
        } catch (_) { }
      }
    } catch (_) { }
  }

  function deleteByIds(ids = []) {
    const list = Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
    if (list.length === 0 || !hasDbFile()) return 0;
    const handle = ensureOpen();
    if (!handle || !stmtDeleteById) return 0;
    try {
      const runDel = handle.transaction((items) => {
        let count = 0;
        for (const id of items) {
          count += stmtDeleteById.run(id).changes;
        }
        return count;
      });
      return runDel(list);
    } catch (_) {
      return 0;
    }
  }

  function clear() {
    if (!db) {
      try { if (fs.existsSync(sqliteFile)) fs.unlinkSync(sqliteFile); } catch (_) { }
      try { if (fs.existsSync(`${sqliteFile}-wal`)) fs.unlinkSync(`${sqliteFile}-wal`); } catch (_) { }
      try { if (fs.existsSync(`${sqliteFile}-shm`)) fs.unlinkSync(`${sqliteFile}-shm`); } catch (_) { }
      return;
    }
    try {
      db.exec('DELETE FROM cold_leads');
    } catch (_) { }
  }

  function count() {
    if (!hasDbFile()) return 0;
    const handle = ensureOpen();
    if (!handle || !stmtCount) return 0;
    try {
      return Number(stmtCount.get()?.cnt || 0);
    } catch (_) {
      return 0;
    }
  }

  function close() {
    if (!db) return;
    try { db.close(); } catch (_) { }
    db = null;
    stmtUpsert = null;
    stmtGetById = null;
    stmtDeleteById = null;
    stmtCount = null;
    stmtIterateAll = null;
  }

  return {
    sqliteFile,
    hasDbFile,
    isAvailable: () => Boolean(BetterSqlite3),
    ensureOpen,
    upsertMany,
    getById,
    getByIds,
    iterateAll,
    deleteByIds,
    clear,
    count,
    close
  };
}

module.exports = { createColdStore };
