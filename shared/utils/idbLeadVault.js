/**
 * shared/utils/idbLeadVault.js
 * Lightweight IndexedDB cold-spill vault so mobile browsers never exceed RAM caps.
 */

const DB_NAME = 'scraper_mobile_vault_v1';
const STORE_NAME = 'leads_overflow';
const DB_VERSION = 1;

function openVaultDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'vaultKey' });
        store.createIndex('by_folder', 'folderKey', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('indexedDB open failed'));
  });
}

export async function spillLeadsToVault(folderKey = 'default', overflowLeads = []) {
  if (!Array.isArray(overflowLeads) || overflowLeads.length === 0) return 0;
  try {
    const db = await openVaultDb();
    const fk = String(folderKey || 'default');
    const saved = await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      let count = 0;
      for (const lead of overflowLeads) {
        const leadId = String(lead?.id || lead?.phone || lead?.name || Math.random().toString(36).slice(2));
        store.put({
          vaultKey: `${fk}::${leadId}`,
          folderKey: fk,
          savedAt: Date.now(),
          lead
        });
        count += 1;
      }
      tx.oncomplete = () => resolve(count);
      tx.onerror = () => resolve(0);
    });
    db.close();
    return saved;
  } catch (_) {
    return 0;
  }
}

export async function readVaultLeads(folderKey = 'default') {
  try {
    const db = await openVaultDb();
    const fk = String(folderKey || 'default');
    const items = await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('by_folder');
      const req = idx.getAll(fk);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result.map((r) => r.lead).filter(Boolean) : []);
      req.onerror = () => resolve([]);
    });
    db.close();
    return items;
  } catch (_) {
    return [];
  }
}

export async function clearVaultFolder(folderKey = 'default') {
  try {
    const db = await openVaultDb();
    const fk = String(folderKey || 'default');
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index('by_folder');
      const req = idx.getAllKeys(fk);
      req.onsuccess = () => {
        for (const k of req.result || []) store.delete(k);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch (_) {}
}
