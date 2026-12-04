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

export function useScrapedFolders({ scanning = false } = {}) {
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeSelection, setActiveSelection] = useState(null); // { folderId, folderTitle, subcategory, sublocation }

  const refreshFolders = useCallback(async () => {
    try {
      setLoading(true);
      const list = await getScrapedFolders();
      setFolders(list);
    } catch (_) {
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
    if (!scanning) return undefined;
    refreshFolders();
    const id = setInterval(() => { refreshFolders(); }, 3000);
    return () => clearInterval(id);
  }, [scanning, refreshFolders]);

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
        const csvText = await res.text();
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
  }, []);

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
    activeSelection,
    refreshFolders,
    loadFolderScope,
    clearFolderSelection,
    exportFolderCsv,
    resumeFolder,
    deleteFolder
  }), [
    folders, loading, activeSelection,
    refreshFolders, loadFolderScope, clearFolderSelection,
    exportFolderCsv, resumeFolder, deleteFolder
  ]);
}
