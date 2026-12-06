/**
 * shared/folders/resumeHelper.js
 * Unified Client & Master Folder Hydrate + Fail-Proof Resume Helper.
 * Keeps zone counts, prior leads, and live SSE session bindings 100% in sync.
 */

export function folderToSweepProgress(folder = {}, leadsCount = 0) {
  const sessionIds = Array.isArray(folder?.sessionIds) ? folder.sessionIds.filter(Boolean) : [];
  const lastSid = sessionIds.length ? sessionIds[sessionIds.length - 1] : '';
  const zones = Array.isArray(folder?.zonesSnapshot) ? folder.zonesSnapshot : [];
  const total = Math.max(1, Number(folder?.totalZones || zones.length || 1));
  const doneIdxCount = Array.isArray(folder?.completedZoneIndices) ? folder.completedZoneIndices.length : 0;
  const completed = Math.min(total, Math.max(Number(folder?.completedZones || 0), doneIdxCount));
  const rawStatus = String(folder?.status || 'stopped').toLowerCase();
  const autoStopped = folder?.stopReason === 'target_reached' || rawStatus === 'target_reached';
  const reportedComplete = ['complete', 'completed'].includes(rawStatus);
  const isActuallyComplete = reportedComplete && completed >= total;
  const status = autoStopped ? 'target_reached' : reportedComplete && !isActuallyComplete ? 'stopped' : rawStatus;
  return {
    sessionId: lastSid,
    folderId: folder?.id || '',
    status,
    autoStopped,
    stopReason: folder?.stopReason || '',
    interrupted: Boolean(folder?.interrupted || status === 'stopped' || status === 'error'),
    overallCompletedMandals: completed,
    totalMandalsAcrossAll: total,
    vendorsFound: Number(leadsCount || folder?.totalLeads || 0),
    percent: isActuallyComplete ? 100 : Math.min(99, Math.round((completed / total) * 100)),
    zones,
    currentZone: zones[Math.min(zones.length - 1, completed)]?.name || ''
  };
}

export function applyLoadedFolderState({
  detail,
  setQuery,
  setCity,
  setCountry,
  resetAllFilters,
  vault,
  stream,
  activeSessionIdRef,
  activeFolderIdRef,
  setHasExecutedSearch,
  setActiveTab
}) {
  if (!detail?.folder) return false;
  const f = detail.folder;
  if (f.query && typeof setQuery === 'function') setQuery(f.query);
  if (f.city && typeof setCity === 'function') setCity(f.city);
  if (f.country && typeof setCountry === 'function') setCountry(f.country);

  const sessionIds = Array.isArray(f.sessionIds) ? f.sessionIds.filter(Boolean) : [];
  const latestSid = sessionIds.length ? sessionIds[sessionIds.length - 1] : '';
  if (activeFolderIdRef) activeFolderIdRef.current = f.id || '';
  if (activeSessionIdRef) activeSessionIdRef.current = latestSid;

  if (typeof resetAllFilters === 'function') resetAllFilters();
  vault?.resetFilters?.();
  if (Array.isArray(detail.leads)) vault?.replaceLeads?.(detail.leads);

  const progress = folderToSweepProgress(f, detail.leads?.length || f.totalLeads || 0);
  stream?.syncFolderProgress?.(progress);
  if (typeof setHasExecutedSearch === 'function') setHasExecutedSearch(true);
  if (typeof setActiveTab === 'function') setActiveTab('leads');
  return true;
}

export async function executeFolderResume({
  folderId,
  scrapedFolders,
  setQuery,
  setCity,
  setCountry,
  resetAllFilters,
  vault,
  stream,
  activeSessionIdRef,
  activeFolderIdRef,
  setHasExecutedSearch,
  setActiveTab
}) {
  const detail = await scrapedFolders?.loadFolderScope?.(folderId, {});
  if (detail?.folder) {
    applyLoadedFolderState({
      detail,
      setQuery,
      setCity,
      setCountry,
      resetAllFilters,
      vault,
      stream,
      activeSessionIdRef,
      activeFolderIdRef,
      setHasExecutedSearch,
      setActiveTab
    });
  }

  const res = await scrapedFolders?.resumeFolder?.(folderId);
  if (!res?.ok) return res;

  if (res.query && typeof setQuery === 'function') setQuery(res.query);
  if ((res.cityName || res.city) && typeof setCity === 'function') setCity(res.cityName || res.city);
  if (res.country && typeof setCountry === 'function') setCountry(res.country);

  if (Array.isArray(res.existingLeads) && res.existingLeads.length > 0) {
    vault?.replaceLeads?.(res.existingLeads);
  }
  if (activeFolderIdRef) activeFolderIdRef.current = res.folderId || folderId;
  if (activeSessionIdRef && res.sessionId) activeSessionIdRef.current = res.sessionId;

  stream?.syncResumeSession?.({
    ...res,
    folderId: res.folderId || folderId
  });

  if (typeof setHasExecutedSearch === 'function') setHasExecutedSearch(true);
  if (typeof setActiveTab === 'function') setActiveTab('leads');
  return res;
}
