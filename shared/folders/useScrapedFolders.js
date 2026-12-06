import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  getScrapedFolders,
  getFolderLeads,
  getFolderExportUrl,
  resumeScrapedFolder,
  deleteScrapedFolder
} from '../utils/foldersGeoApi';
import { getAuthToken } from '../utils/apiConfig';
import { getAutoOpenGoogleSheets, launchCsvInGoogleSheets, parseCsvMatrix } from '../utils/googleSheetsLauncher';
import { getLeadDisplayTaxonomy } from '../data/leadDisplayTaxonomy.js';

function mapFolderExportLabels(csvText, folderTitle) {
  const rows = parseCsvMatrix(csvText);
  if (rows.length < 2) return csvText;
  const header = rows[0].map((cell) => String(cell || '').trim().toLowerCase());
  const indexes = {
    intent: header.indexOf('business intent'),
    subcategory: header.indexOf('subcategory'),
    category: header.indexOf('category'),
    country: header.indexOf('country')
  };
  if (indexes.intent < 0 || indexes.category < 0) return csvText;

  const output = rows.map((row, rowIndex) => {
    if (rowIndex === 0) return row;
    const display = getLeadDisplayTaxonomy({
      businessModel: row[indexes.intent],
      matchedSubcategory: indexes.subcategory >= 0 ? row[indexes.subcategory] : '',
      category: row[indexes.category],
      country: indexes.country >= 0 ? row[indexes.country] : ''
    }, folderTitle, indexes.country >= 0 ? row[indexes.country] : 'IN');
    row[indexes.intent] = display.businessIntent;
    if (indexes.subcategory >= 0) row[indexes.subcategory] = display.subcategory;
    row[indexes.category] = display.category;
    return row;
  });

  return output.map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

export function useScrapedFolders({ scanning = false, watchRuns = false } = {}) {
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [activeSelection, setActiveSelection] = useState(null); // { folderId, folderTitle, subcategory, sublocation }

  const refreshFolders = useCallback(async () => {
    try {
      setLoading(true);
      const list = await getScrapedFolders();
      setFolders(list);
      setLoadError('');
    } catch (error) {
      setLoadError(error?.message || 'Could not load saved folders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshFolders();
    const onRefresh = () => { refreshFolders(); };
    if (typeof window !== 'undefined') window.addEventListener('scraper:folders-refresh', onRefresh);
    return () => {
      if (typeof window !== 'undefined') window.removeEventListener('scraper:folders-refresh', onRefresh);
    };
  }, [refreshFolders]);

  useEffect(() => {
    if (!scanning && !watchRuns) return undefined;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshFolders();
    }, scanning ? 3000 : 5000);
    return () => clearInterval(id);
  }, [scanning, watchRuns, refreshFolders]);

  const loadFolderScope = useCallback(async (folderId, { subcategory = '', sublocation = '', segment = '', runSessionId = '' } = {}) => {
    const detail = await getFolderLeads(folderId, { subcategory, sublocation, segment, runSessionId });
    if (detail?.ok) {
      setActiveSelection({
        folderId,
        folderTitle: detail.folder?.title || 'Scraped Folder',
        subcategory: subcategory || '',
        sublocation: sublocation || '',
        segment: segment || '',
        runSessionId: runSessionId || '',
        leadCount: detail.leads?.length || 0
      });
    }
    return detail;
  }, []);

  const clearFolderSelection = useCallback(() => {
    setActiveSelection(null);
  }, []);

  const exportFolderCsv = useCallback(async (folderId, { subcategory = '', sublocation = '', segment = '', runSessionId = '', openSheets = null } = {}) => {
    const url = getFolderExportUrl(folderId, { subcategory, sublocation, segment, runSessionId });
    const wantSheets = openSheets === true || (openSheets !== false && getAutoOpenGoogleSheets());
    const win = wantSheets && typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null;
    try {
      const headers = {};
      const token = getAuthToken() || (localStorage.getItem('scraper.session.v1') && JSON.parse(localStorage.getItem('scraper.session.v1'))?.token);
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(url, { headers, credentials: 'include' });
      if (res.ok) {
        const rawCsvText = await res.text();
        const folderTitle = folders.find((folder) => String(folder.id) === String(folderId))?.title || '';
        const csvText = mapFolderExportLabels(rawCsvText, folderTitle);
        const parsedRows = parseCsvMatrix(csvText);
        if (parsedRows.length < 2) {
          if (win && !win.closed) { try { win.close(); } catch (_) {} }
          return '';
        }
        const blob = new Blob([csvText.startsWith('\ufeff') ? csvText : '\ufeff' + csvText], { type: 'text/csv;charset=utf-8;' });
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = `${folderId}_leads.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
        if (wantSheets) {
          void launchCsvInGoogleSheets({ csvText, title: `${folderId}_leads`, authToken: token || '', targetWindow: win });
        }
        return csvText;
      }
    } catch (_) {}
    if (win && !win.closed) { try { win.close(); } catch (_) {} }
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return '';
  }, [folders]);

  const resumeFolder = useCallback(
    async (folderId) => {
      const res = await resumeScrapedFolder(folderId);
      await refreshFolders();
      return res;
    },
    [refreshFolders]
  );

  const deleteFolder = useCallback(
    async (folderId, cockpitCtx = {}) => {
      const target = folders.find((f) => f.id === folderId);
      const res = await deleteScrapedFolder(folderId);
      setFolders((prev) => prev.filter((f) => f.id !== folderId));
      const { activeSessionId = '', query = '', city = '' } = cockpitCtx || {};
      const qLow = String(query || '').trim().toLowerCase();
      const cLow = String(city || '').trim().toLowerCase();
      const folderMeta = res?.folder || target;
      const sessionIds = folderMeta?.sessionIds || target?.sessionIds || [];
      const sameQueryCity = Boolean(
        folderMeta && qLow && cLow &&
        String(folderMeta.query || '').trim().toLowerCase() === qLow &&
        String(folderMeta.city || '').trim().toLowerCase() === cLow
      );
      const shouldClearCockpit = Boolean(
        activeSelection?.folderId === folderId ||
        (activeSessionId && (activeSessionId === folderId || sessionIds.includes(activeSessionId))) ||
        sameQueryCity
      );
      setActiveSelection((curr) => (curr?.folderId === folderId ? null : curr));
      return { ...res, shouldClearCockpit };
    },
    [folders, activeSelection]
  );

  return useMemo(() => ({
    folders,
    loading,
    loadError,
    activeSelection,
    refreshFolders,
    loadFolderScope,
    clearFolderSelection,
    exportFolderCsv,
    resumeFolder,
    deleteFolder
  }), [
    folders, loading, loadError, activeSelection,
    refreshFolders, loadFolderScope, clearFolderSelection,
    exportFolderCsv, resumeFolder, deleteFolder
  ]);
}
