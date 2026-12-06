import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from '@shared/ui/toast';
import { RefreshCw, FolderArchive } from 'lucide-react';
import EDITION_CONFIG from '../edition.config';
import { IS_DESKTOP } from '../desktop';
import { useSweepStream } from './hooks/useSweepStream';
import { useLeadsVault } from './hooks/useLeadsVault';
import { useScrapedFolders } from '@shared/folders/useScrapedFolders';
import ScrapedFoldersModal from '@shared/folders/ScrapedFoldersModal';
import { applyLoadedFolderState, executeFolderResume } from '@shared/folders/resumeHelper';
import { useCityZones } from '@shared/cockpit/useCityZones';
import CockpitMissionBar from '@shared/cockpit/CockpitMissionBar';
import ZoneActivityHud from '@shared/cockpit/ZoneActivityHud';
import AdminSitePopupHost from '@shared/popups/AdminSitePopupHost';
import { safeLeadId } from './utils/safeTypes';
import CommandCenterHeader from './components/CommandCenterHeader';
import CockpitGuide from '@shared/cockpit/CockpitGuide';
import CockpitLeadMetrics from '@shared/cockpit/CockpitLeadMetrics';
import LeadsTableView from './components/views/LeadsTableView';
import CockpitDossierDrawer from './components/dossier/CockpitDossierDrawer';
import MissionCompleteDrawer from './components/popups/MissionCompleteDrawer';
import { exportLeadsToVcf } from '../utils/whatsappCatalog';
import { getSessions, getScrapeJobs, deleteSession, deepEnrichVendor, deepEnrichBatch } from './api';
import PromoTopBar from '@shared/search/PromoTopBar';
import PlanExhaustedBanner from '@shared/components/PlanExhaustedBanner';
import MobileBottomNav from '@shared/mobile/MobileBottomNav';
import { openPublishContactsModal } from '@shared/ui/PublishContactsModal';
import { fetchPostScrapeQuotaInfo } from '@shared/utils/quotaReminder';

const PENDING_LAUNCH_KEY = 'lp_pending_launch';
export default function CommandCenter({ edition = EDITION_CONFIG }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCountry = (searchParams.get('country') || 'IN').toUpperCase();
  const initialQuery = searchParams.get('q') || searchParams.get('query') || '';
  const initialCity = searchParams.get('city') || '';
  const initialZoneMode = searchParams.get('zoneMode') === 'smart' ? 'smart' : 'all';
  const [query, setQuery] = useState(initialQuery);
  const [city, setCity] = useState(initialCity);
  const [country, setCountry] = useState(initialCountry);
  const [strategy, setStrategy] = useState(edition.isMaster ? 'district' : 'smart');
  const [targetLeads, setTargetLeads] = useState(0);
  const [activeTab, setActiveTab] = useState('leads');
  const [enrichingVendor, setEnrichingVendor] = useState(false);
  const [hasExecutedSearch, setHasExecutedSearch] = useState(!IS_DESKTOP || Boolean(initialQuery && initialCity));
  const [selectedVendor, setSelectedVendor] = useState(null);
  const [missionCompleteRun, setMissionCompleteRun] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [isFoldersModalOpen, setIsFoldersModalOpen] = useState(false);
  const [showLeadMetrics, setShowLeadMetrics] = useState(false);
  const [upgradeState, setUpgradeState] = useState(null);
  const autoStartRef = useRef(false);
  const hasExecutedRef = useRef(hasExecutedSearch);
  const scanningRef = useRef(false);
  hasExecutedRef.current = hasExecutedSearch;
  const vault = useLeadsVault({ country });
  const scrapedFolders = useScrapedFolders();
  const cityZones = useCityZones({ city, country, initialMode: initialZoneMode });
  const [filterState, setFilterState] = useState({
    query: '', phoneOnly: false, landlineOnly: false, whatsAppOnly: false, dmOnly: false, websiteOnly: false, noWebsiteOnly: false, emailOnly: false, deepOnly: false, primeOnly: false, minRating: 0, sort: 'newest'
  });

  const handleFilterChange = useCallback((key, val) => {
    setFilterState((prev) => ({ ...prev, [key]: val }));
    if (key === 'query') vault.setSearchQuery(val);
    if (key === 'source') vault.setSourceFilter(val || 'all');
    if (key === 'phoneOnly') { vault.setMobileOnly(val); if (val) vault.setLandlineOnly(false); }
    if (key === 'landlineOnly') { vault.setLandlineOnly(val); if (val) vault.setMobileOnly(false); }
    if (key === 'whatsAppOnly') vault.setWhatsappOnly(Boolean(val));
    if (key === 'dmOnly') vault.setDecisionMakerOnly(Boolean(val));
    if (key === 'websiteOnly') { vault.setWebsiteOnly(val); if (val) vault.setNoWebsiteOnly(false); }
    if (key === 'noWebsiteOnly') { vault.setNoWebsiteOnly(val); if (val) vault.setWebsiteOnly(false); }
    if (key === 'emailOnly') vault.setEmailOnly(Boolean(val));
    if (key === 'deepOnly') vault.setDeepOnly(Boolean(val));
    if (key === 'primeOnly') { vault.setMobileOnly(val); vault.setMinRating(val ? 4 : 0); }
    if (key === 'minRating') vault.setMinRating(val);
    if (key === 'sort') vault.setSortOrder(val || 'newest');
  }, [vault]);

  const handleResetFilters = useCallback(() => {
    setFilterState({ query: '', source: 'all', phoneOnly: false, landlineOnly: false, whatsAppOnly: false, dmOnly: false, websiteOnly: false, noWebsiteOnly: false, emailOnly: false, deepOnly: false, primeOnly: false, minRating: 0, sort: 'newest' });
    vault.resetFilters();
  }, [vault]);

  const refreshSessions = useCallback(async () => {
    try {
      setLoadingSessions(true);
      const data = await getSessions();
      if (Array.isArray(data)) setSessions(data);
    } catch (_) { /* ignore */ } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => { refreshSessions(); }, [refreshSessions]);

  useEffect(() => {
    if (!selectedVendor) return;
    const targetId = safeLeadId(selectedVendor);
    const found = vault.vendors.find((v) => safeLeadId(v) === targetId);
    if (found && found !== selectedVendor) setSelectedVendor(found);
  }, [vault.vendors, selectedVendor]);

  const activeSessionIdRef = useRef('');
  const activeFolderIdRef = useRef('');
  const pendingSweepResetRef = useRef(false);

  const stream = useSweepStream({
    isMaster: Boolean(edition.isMaster),
    onVendorReceived: useCallback((vendor, incomingSessionId) => {
      const targetSid = incomingSessionId || vendor?.sessionId || '';
      if (activeSessionIdRef.current && targetSid && targetSid !== activeSessionIdRef.current) return;
      // Never adopt a background search's session before this sandbox starts.
      if (!activeSessionIdRef.current) {
        if (!targetSid) return;
        if (!scanningRef.current && !hasExecutedRef.current) return;
        activeSessionIdRef.current = targetSid;
      }
      if (hasExecutedRef.current || scanningRef.current) vault.ingestLead(vendor);
    }, [vault]),
    onActivePoint: useCallback(() => {}, []),
    onSweepFinished: useCallback(async (payload) => {
      const sid = payload?.sessionId || activeSessionIdRef.current;
      if (sid) {
        try { localStorage.setItem('lp_cockpit_last_session', String(sid)); } catch (_) { /* ignore */ }
      }
      let syncedCount = vault.metrics.total;
      if (sid) {
        try {
          const detail = await scrapedFolders.loadFolderScope(payload?.folderId || activeFolderIdRef.current || sid, {});
          if (sid !== activeSessionIdRef.current) return;
          if (Array.isArray(detail?.leads) && detail.leads.length >= syncedCount) {
            vault.replaceLeads(detail.leads);
            syncedCount = detail.leads.length;
          }
        } catch (_) { /* ignore */ }
      }
      const st = String(payload?.status || '').toLowerCase();
      const doneZ = Number(payload?.overallCompletedMandals ?? 0), totalZ = Number(payload?.totalMandalsAcrossAll ?? 0);
      if (st === 'target_reached' || ((st === 'complete' || st === 'completed') && (totalZ <= 1 || doneZ >= totalZ))) {
        toast.success(`Sweep complete: ${syncedCount} unique leads saved to Folders.`);
        const quotaInfo = await fetchPostScrapeQuotaInfo({ isMaster: Boolean(edition.isMaster) });
        if (sid && sid !== activeSessionIdRef.current) return;
        setMissionCompleteRun({ query, city, leadsCount: syncedCount, mobilesCount: vault.metrics.mobiles, quotaInfo, completionType: st === 'target_reached' ? 'target' : 'complete' });
      } else { toast(`Sweep paused (${doneZ}/${totalZ || '?'} zones) — ${syncedCount} leads saved. Click Resume to continue.`); }
      refreshSessions();
      scrapedFolders.refreshFolders();
    }, [query, city, vault, refreshSessions, scrapedFolders])
  });
  scanningRef.current = stream.scanning;

  useEffect(() => {
    const run = stream.currentRun;
    const sessionId = String(run?.sessionId || run?.runId || '');
    if (!stream.scanning || !sessionId || activeSessionIdRef.current === sessionId) return;
    activeSessionIdRef.current = sessionId;
    activeFolderIdRef.current = run.folderId || activeFolderIdRef.current;
    if (run.query) setQuery(run.query);
    if (run.city) setCity(run.city);
    if (run.country) setCountry(String(run.country).toUpperCase());
    setHasExecutedSearch(true);
  }, [stream.currentRun, stream.scanning]);

  const restoredLastSessionRef = useRef(false);
  useEffect(() => {
    if (restoredLastSessionRef.current || searchParams.has('folderId') || searchParams.has('resumeFolder') || searchParams.get('autoStart') === '1') return undefined;
    let alive = true;
    const restore = async () => {
      try {
        const [jobs, savedSessions] = await Promise.all([getScrapeJobs(), getSessions()]);
        if (!alive || stream.scanning || (jobs?.jobs || []).some((job) => ['running', 'enriching'].includes(String(job.status || '').toLowerCase()) && Boolean(job.isMaster) === Boolean(edition.isMaster))) return;
        restoredLastSessionRef.current = true;
        const sessionId = localStorage.getItem('lp_cockpit_last_session');
        if (!sessionId) return;
        const saved = (Array.isArray(savedSessions) ? savedSessions : []).find((item) => String(item.id || item.sessionId) === String(sessionId));
        activeSessionIdRef.current = sessionId;
        activeFolderIdRef.current = saved?.folderId || '';
        if (saved?.query) setQuery(saved.query);
        if (saved?.city || saved?.location) setCity(saved.city || saved.location);
        if (saved?.country) setCountry(String(saved.country).toUpperCase());
        setHasExecutedSearch(true);
        await vault.loadSessionLeads(sessionId);
      } catch (_) { /* saved results remain available through Folders */ }
    };
    void restore();
    return () => { alive = false; };
  }, [searchParams, stream.scanning, edition.isMaster, vault.loadSessionLeads]);
  useEffect(() => {
    if (!stream.scanning) return undefined;
    const id = setInterval(() => scrapedFolders.refreshFolders(), 3500);
    return () => clearInterval(id);
  }, [stream.scanning, scrapedFolders]);
  const [activeSubcategories, setActiveSubcategories] = useState(undefined);

  const handleStartSweep = useCallback(async (customSubcategories, explicitZones, overrides = {}) => {
    const qRun = String(overrides.query ?? query).trim();
    const cRun = String(overrides.city ?? city).trim();
    const ccRun = String(overrides.country ?? country).toUpperCase();
    const zMode = overrides.zoneMode || cityZones.zoneMode;
    if (!qRun || !cRun) {
      toast.error('Enter a business category and city on the Search page first.');
      return;
    }
    if (qRun !== query) setQuery(qRun);
    if (cRun !== city) setCity(cRun);
    if (ccRun !== country) setCountry(ccRun);
    const subs = Array.isArray(customSubcategories) ? customSubcategories : undefined;
    const resolvedCityName = cityZones.zoneData?.cityName || cityZones.zoneData?.city || '';
    const isSameCity = resolvedCityName &&
      resolvedCityName.toLowerCase() === cRun.toLowerCase();
    const chosenZones =
      Array.isArray(explicitZones)
        ? explicitZones
        : (isSameCity && cityZones.selectedZoneNames && ccRun === country)
          ? cityZones.effectiveZones
          : undefined;
    setActiveSubcategories(subs);
    try {
      hasExecutedRef.current = true;
      scanningRef.current = true;
      const clientSid = `sweep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      activeSessionIdRef.current = clientSid;
      pendingSweepResetRef.current = false;
      vault.clearVault();
      scrapedFolders.clearFolderSelection();
      if (searchParams.has('folderId')) {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('folderId');
        setSearchParams(nextParams, { replace: true });
      }
      setHasExecutedSearch(true);
      setUpgradeState(null);
      const started = await stream.startSweep({
        query: qRun, city: cRun, country: ccRun, strategy,
        zoneMode: zMode, selectedZones: chosenZones, subcategories: subs,
        targetLeads: Number(overrides.targetLeads ?? targetLeads) || 0,
        locationMeta: overrides.locationMeta,
        sessionId: clientSid
      });
      if (started?.sessionId) activeSessionIdRef.current = started.sessionId;
      activeFolderIdRef.current = started?.folderId || '';
      scrapedFolders.refreshFolders();
      toast.success(`Sweeping ${qRun} in ${cRun}…`);
    } catch (err) {
      pendingSweepResetRef.current = false;
      if (err?.upgradeRequired) { setUpgradeState({ message: err.message, reason: err.upgradeReason }); return; }
      toast.error(err?.message || 'Failed to start sweep.');
    }
  }, [query, city, country, strategy, targetLeads, cityZones, stream, vault, scrapedFolders]);

  // Auto-launch sweep cleanly when navigated directly from Landing Search Bar (?autoStart=1)
  useEffect(() => {
    if (autoStartRef.current) return;
    if (searchParams.get('autoStart') !== '1') return;

    autoStartRef.current = true;
    let pending = null;
    try {
      const raw = sessionStorage.getItem(PENDING_LAUNCH_KEY);
      if (raw) pending = JSON.parse(raw);
      sessionStorage.removeItem(PENDING_LAUNCH_KEY);
    } catch (_) { /* ignore */ }

    const qUrl = pending?.query || searchParams.get('q') || '';
    const cUrl = pending?.city || searchParams.get('city') || '';
    const ccUrl = (pending?.country || searchParams.get('country') || 'IN').toUpperCase();
    const modeUrl = pending?.zoneMode || (searchParams.get('zoneMode') === 'smart' ? 'smart' : 'all');

    if (qUrl) setQuery(qUrl);
    if (cUrl) setCity(cUrl);
    if (ccUrl) setCountry(ccUrl);
    if (modeUrl) cityZones.setZoneMode(modeUrl);
    const cleanParams = new URLSearchParams(searchParams);
    cleanParams.delete('autoStart');
    setSearchParams(cleanParams, { replace: true });
    if (qUrl && cUrl) {
      handleStartSweep(pending?.subcategories, pending?.selectedZones, {
        query: qUrl, city: cUrl, country: ccUrl, zoneMode: modeUrl, locationMeta: pending?.locationMeta
      });
    }
  }, [searchParams, setSearchParams, cityZones, handleStartSweep]);

  const handleStopSweep = useCallback(async () => {
    try {
      const result = await stream.stopSweep();
      if (result?.ok === false) throw new Error(result.error || 'The server did not stop the sweep.');
      scanningRef.current = false;
      scrapedFolders.refreshFolders();
      toast('Sweep paused and saved to Folders.');
    } catch (err) {
      toast.error(err?.message || 'Failed to stop the sweep. Check the connection and try again.');
    }
  }, [stream, scrapedFolders]);

  const handleExportCsv = useCallback(async () => {
    try {
      const exported = await vault.exportCsv(`${query || 'leads'}_${city || country}.csv`, { query, country, city });
      if (exported) toast.success(`CSV downloaded with ${vault.metrics.filtered.toLocaleString()} visible leads.`);
      else toast.error('There are no visible leads to export. Clear filters or load a saved folder first.');
    } catch (err) { toast.error(err?.message || 'CSV export failed.'); }
  }, [vault, query, city, country]);

  const handleResumeSweep = useCallback(async () => {
    try {
      const fId = activeFolderIdRef.current;
      if (fId) {
        const res = await executeFolderResume({
          folderId: fId, scrapedFolders, setQuery, setCity, setCountry,
          resetAllFilters: handleResetFilters, vault, stream,
          activeSessionIdRef, activeFolderIdRef, setHasExecutedSearch, setActiveTab
        });
        if (res?.ok) { toast.success('Resuming remaining zones at 0 extra cost…'); return; }
      }
      const nextZoneIdx = stream.sweepProgress?.overallCompletedMandals || 0;
      const resumed = await stream.startSweep({
        query, city, country, strategy, zoneMode: cityZones.zoneMode,
        selectedZones: cityZones.selectedZoneNames ? cityZones.effectiveZones : undefined,
        subcategories: activeSubcategories, startZoneIndex: nextZoneIdx,
        targetLeads: Number(targetLeads) || 0,
        resumeSessionId: activeSessionIdRef.current || undefined,
        resumeFolderId: fId || undefined
      });
      if (resumed?.sessionId) activeSessionIdRef.current = resumed.sessionId;
      if (resumed?.folderId) activeFolderIdRef.current = resumed.folderId;
      toast.success('Resuming sweep…');
    } catch (err) { if (err?.upgradeRequired) setUpgradeState({ message: err.message, reason: err.upgradeReason }); else toast.error(err?.message || 'Failed to resume sweep.'); }
  }, [query, city, country, strategy, targetLeads, cityZones, activeSubcategories, stream, scrapedFolders, vault, handleResetFilters]);

  const handleNewSearch = useCallback(() => {
    navigate('/');
  }, [navigate]);

  const handleLoadFolderScope = useCallback(async (folderId, scope = {}) => {
    const detail = await scrapedFolders.loadFolderScope(folderId, scope);
    if (applyLoadedFolderState({
      detail, setQuery, setCity, setCountry,
      resetAllFilters: handleResetFilters, vault, stream,
      activeSessionIdRef, activeFolderIdRef, setHasExecutedSearch, setActiveTab
    })) {
      toast.success(`Loaded ${detail.leads.length} leads from "${detail.folder?.title || 'Folder'}"`);
    }
  }, [scrapedFolders, vault, stream, handleResetFilters]);

  const autoFolderRef = useRef('');
  useEffect(() => {
    const targetFolderId = searchParams.get('folderId') || searchParams.get('resumeFolder');
    if (!targetFolderId || autoFolderRef.current === targetFolderId) return;
    autoFolderRef.current = targetFolderId;
    void handleLoadFolderScope(targetFolderId).catch(() => toast.error('Could not open this saved folder. Return to Folders to try again.'));
  }, [searchParams, handleLoadFolderScope]);

  const displayedVendors = vault.filteredVendors;
  const pageRows = vault.pageRows;
  const pageCount = vault.pageCount;

  return (
    <div className="lp-canvas-bg lp-cockpit-shell lp-cockpit--classic">
      <CommandCenterHeader
        navigate={navigate}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        effectiveRuns={scrapedFolders.folders.length ? scrapedFolders.folders : sessions}
        isEngineReady={stream.sseStatus === 'open'}
        sseStatus={stream.sseStatus}
        isMaster={edition.isMaster}
        searchCountry={country}
        onOpenFolders={() => setIsFoldersModalOpen(true)}
        foldersCount={scrapedFolders.folders.length}
      />

      <main className="lp-cockpit-main">
        {upgradeState && <PlanExhaustedBanner message={upgradeState.message} reason={upgradeState.reason} onDismiss={() => setUpgradeState(null)} />}
        <div className="lp-cockpit-split">
        <div className="lp-cockpit-left">
          <div className="lp-cockpit-deck-classic">
            <CockpitGuide />
            <PromoTopBar country={country} />
            <CockpitMissionBar
              query={query} city={city} country={country}
              scanning={stream.scanning} stopping={stream.stopping}
              targetLeads={targetLeads} onChangeTargetLeads={setTargetLeads}
              onNewSearch={handleNewSearch} onStopSweep={handleStopSweep}
              onExportCsv={handleExportCsv}
              onPublishPage={() => openPublishContactsModal({ query, city, country, sessionId: activeSessionIdRef.current, leads: vault.filteredVendors })}
            />
            <ZoneActivityHud
              activePoint={stream.activePoint}
              sweepProgress={stream.sweepProgress}
              scanning={stream.scanning}
              totalLeads={vault.metrics.total}
              totalPhones={vault.metrics.withPhone}
              telemetry={stream.telemetry}
              onResumeSweep={handleResumeSweep}
              zonesCount={Number(stream.sweepProgress?.totalMandalsAcrossAll || stream.currentRun?.totalZones || 0)}
            />
            <CockpitLeadMetrics metrics={vault.metrics} scanning={stream.scanning} progress={stream.sweepProgress} expanded={showLeadMetrics} onToggle={() => setShowLeadMetrics((value) => !value)} />
          </div>

            {activeTab === 'leads' ? (
              <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                <div className="lp-glass-subtle" data-guide-target="lead-results" style={{ padding: 12, flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                  <LeadsTableView
                    filters={filterState} updateFilter={handleFilterChange} onResetFilters={handleResetFilters}
                    filteredVendors={displayedVendors} pageRows={pageRows} syncNonce={vault.syncNonce}
                    currentPage={vault.currentPage} pageSize={vault.pageSize} pageCount={pageCount}
                    setPage={vault.setCurrentPage} setPageSize={vault.setPageSize}
                    country={country} query={query} scanning={stream.scanning}
                    freshLeadIds={vault.freshLeadIds} phoneJustFoundIds={vault.phoneJustFoundIds}
                    setSelectedVendor={setSelectedVendor}
                    onSaveToFolder={() => setIsFoldersModalOpen(true)}
                    folders={scrapedFolders.folders}
                    activeSelection={scrapedFolders.activeSelection}
                    onClearFolderSelection={() => { scrapedFolders.clearFolderSelection(); vault.clearVault(); }}
                    onQuickOpenFolder={(id) => handleLoadFolderScope(id, {})}
                    onOpenFoldersModal={() => setIsFoldersModalOpen(true)}
                    onDeepEnrichPage={async (rows) => {
                      const ids = (rows || []).map((r) => r.id).filter(Boolean);
                      if (ids.length === 0) return;
                      const res = await deepEnrichBatch(ids, stream.currentRun?.sessionId || null);
                      toast.success(`Deep enriching ${res?.queued || ids.length} visible leads live...`);
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="lp-glass-subtle" style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <FolderArchive size={16} color="#d97706" /> Saved Runs ({sessions.length})
                  </h2>
                  <button type="button" onClick={refreshSessions} disabled={loadingSessions} style={{ padding: 6, borderRadius: 8, border: 'none', background: '#f8fafc', cursor: 'pointer' }}>
                    <RefreshCw size={14} />
                  </button>
                </div>
                {sessions.length === 0 ? (
                  <div style={{ padding: 32, textAlign: 'center', fontSize: 12.5, color: 'var(--lp-ink-4)' }}>No saved runs yet.</div>
                ) : (
                  sessions.map((s) => (
                    <div key={s.id || s.sessionId} style={{ padding: '10px 0', borderBottom: '1px solid rgba(15,23,42,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>{s.name || s.query || 'Saved Run'}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--lp-ink-4)' }}>{s.location || s.city || country} · {s.leadsHarvested || 0} leads</div>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" onClick={() => { vault.loadSessionLeads(s.id || s.sessionId); setActiveTab('leads'); }} style={{ padding: '4px 10px', borderRadius: 8, border: '1px solid rgba(217,119,6,0.34)', background: '#fffbeb', color: '#92400e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Load</button>
                        <button type="button" onClick={async () => { await deleteSession(s.id || s.sessionId); refreshSessions(); }} style={{ padding: '4px 10px', borderRadius: 8, border: '1px solid rgba(225,29,72,0.24)', background: '#fff1f2', color: '#be123c', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Delete</button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
        </div>
        </div>
      </main>

      <ScrapedFoldersModal
        isOpen={isFoldersModalOpen} onClose={() => setIsFoldersModalOpen(false)}
        folders={scrapedFolders.folders} loading={scrapedFolders.loading} onRefresh={scrapedFolders.refreshFolders}
        onLoadScope={handleLoadFolderScope} onExportCsv={(id, scope) => scrapedFolders.exportFolderCsv(id, scope)}
        onExportVcf={async (folder) => {
          const detail = await scrapedFolders.loadFolderScope(folder.id, {});
          if (detail?.leads?.length) exportLeadsToVcf(detail.leads, `${folder.query}_${folder.city}_contacts`);
        }}
        onResumeFolder={async (id) => {
          const r = await executeFolderResume({ folderId: id, scrapedFolders, setQuery, setCity, setCountry, resetAllFilters: handleResetFilters, vault, stream, activeSessionIdRef, activeFolderIdRef, setHasExecutedSearch, setActiveTab });
          if (r?.ok) toast.success(`Resuming remaining zones (${r.existingLeadsCount || 0} leads restored, 0 extra credit).`);
        }}
        onDeleteFolder={async (id) => { const r = await scrapedFolders.deleteFolder(id, { activeSessionId: activeSessionIdRef.current, query, city }); if (r?.shouldClearCockpit) { if (stream.scanning) stream.stopSweep?.(); activeSessionIdRef.current = ''; vault.clearVault(); setSelectedVendor(null); } }}
      />

      {selectedVendor && (
        <CockpitDossierDrawer
          vendor={selectedVendor} country={country} query={query} onClose={() => setSelectedVendor(null)}
          onSaveToFolder={() => setIsFoldersModalOpen(true)} enriching={enrichingVendor}
          onDeepEnrich={async (vendor) => {
            if (!vendor?.id || enrichingVendor) return;
            try {
              setEnrichingVendor(true);
              const res = await deepEnrichVendor(vendor.id);
              if (res?.vendor) { vault.ingestLead(res.vendor); setSelectedVendor(res.vendor); toast.success('Deep contact & social hunt finished.'); }
            } catch (err) { toast.error(err?.response?.data?.error || 'Deep enrich failed.'); } finally { setEnrichingVendor(false); }
          }}
        />
      )}

      {missionCompleteRun && (
        <MissionCompleteDrawer isOpen={Boolean(missionCompleteRun)} completionType={missionCompleteRun.completionType} leadsCount={missionCompleteRun.leadsCount} mobilesCount={missionCompleteRun.mobilesCount} whatsappCount={vault.metrics.whatsapps} quotaInfo={missionCompleteRun.quotaInfo} onUpgradePlan={() => { setMissionCompleteRun(null); navigate('/pricing?upgrade=1'); }} onExportCsv={handleExportCsv} onOpenFolder={() => { setMissionCompleteRun(null); setIsFoldersModalOpen(true); }} onClose={() => setMissionCompleteRun(null)} />
      )}
      <MobileBottomNav mode="cockpit" tone="light" activeTab={activeTab} leadsCount={vault.metrics.total} onSelectTab={setActiveTab} onOpenFolders={() => setIsFoldersModalOpen(true)} onFocusSearch={() => navigate('/')} />
      <AdminSitePopupHost isMaster={Boolean(edition.isMaster)} />
    </div>
  );
}
