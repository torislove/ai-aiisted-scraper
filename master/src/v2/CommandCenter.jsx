/**
 * master/src/v2/CommandCenter.jsx
 * Standalone Master Fleet Command Center (Strictly District & State Scale across the 5 Sovereign Markets).
 * Completely separated from client/src/v2/CommandCenter.jsx.
 * Execution Order: District HQ Urban Wards -> Towns -> Mandals / Sub-Divisions.
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from '@shared/ui/toast';
import { Users, MessageCircle, Phone, Mail, RefreshCw, FolderArchive } from 'lucide-react';
import EDITION_CONFIG from '../edition.config';
import { IS_DESKTOP } from '../desktop';
import { useMasterStream } from './hooks/useMasterStream';
import { useMasterZones } from './hooks/useMasterZones';
import { useLeadsVault } from './hooks/useLeadsVault';
import { useScrapedFolders } from '@shared/folders/useScrapedFolders';
import ScrapedFoldersModal from '@shared/folders/ScrapedFoldersModal';
import StatTile from '@shared/ui/StatTile';
import { safeLeadId } from './utils/safeTypes';
import CommandCenterHeader from './components/CommandCenterHeader';
import CockpitMissionBar from '@shared/cockpit/CockpitMissionBar';
import ZoneActivityHud from '@shared/cockpit/ZoneActivityHud';
import CockpitSystemSidebar from '@shared/cockpit/CockpitSystemSidebar';
import AdminSitePopupHost from '@shared/popups/AdminSitePopupHost';
import LeadsTableView from './components/views/LeadsTableView';
import { useExtension } from './context/extensionState';
import CockpitDossierDrawer from './components/dossier/CockpitDossierDrawer';
import MissionCompleteDrawer from './components/popups/MissionCompleteDrawer';
import { deepEnrichBatch } from './apiMaster';
import { exportLeadsToVcf } from '../utils/whatsappCatalog';
import { getSessions, deleteSession, deepEnrichVendor } from './api';
import MasterOmniSearchBar from './components/MasterOmniSearchBar';
import MobileBottomNav from '@shared/mobile/MobileBottomNav';
import { openPublishContactsModal } from '@shared/ui/PublishContactsModal';

export default function CommandCenter({ edition = EDITION_CONFIG }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCountry = (searchParams.get('country') || 'IN').toUpperCase();
  const initialQuery = searchParams.get('q') || searchParams.get('query') || '';
  const initialCity = searchParams.get('city') || '';

  const [query, setQuery] = useState(initialQuery);
  const [city, setCity] = useState(initialCity);
  const [country, setCountry] = useState(initialCountry);
  const [targetLeads, setTargetLeads] = useState(0);
  const [activeTab, setActiveTab] = useState('leads');
  const [enrichingVendor, setEnrichingVendor] = useState(false);
  const [hasExecutedSearch, setHasExecutedSearch] = useState(!IS_DESKTOP || Boolean(initialQuery && initialCity));
  const [selectedVendor, setSelectedVendor] = useState(null);
  const [missionCompleteRun, setMissionCompleteRun] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [isFoldersModalOpen, setIsFoldersModalOpen] = useState(false);
  const [cockpitSearchOpen, setCockpitSearchOpen] = useState(false);
  const [activeSubcategories, setActiveSubcategories] = useState(undefined);
  const [upgradeMessage, setUpgradeMessage] = useState('');

  const hasExecutedRef = useRef(hasExecutedSearch);
  const scanningRef = useRef(false);
  const activeSessionIdRef = useRef('');
  const pendingSweepResetRef = useRef(false);
  const autoStartRef = useRef(false);
  hasExecutedRef.current = hasExecutedSearch;

  const extension = useExtension();
  const vault = useLeadsVault({ country });
  const scrapedFolders = useScrapedFolders();
  const masterZones = useMasterZones(city, country);

  const [filterState, setFilterState] = useState({
    query: '', source: 'all', phoneOnly: false, landlineOnly: false, whatsAppOnly: false, dmOnly: false, websiteOnly: false, noWebsiteOnly: false, emailOnly: false, deepOnly: false, primeOnly: false, minRating: 0, sort: 'newest'
  });

  const handleFilterChange = useCallback((key, val) => {
    setFilterState((prev) => {
      const next = { ...prev, [key]: val };
      if (key === 'phoneOnly' && val) next.landlineOnly = false;
      if (key === 'landlineOnly' && val) next.phoneOnly = false;
      if (key === 'websiteOnly' && val) next.noWebsiteOnly = false;
      if (key === 'noWebsiteOnly' && val) next.websiteOnly = false;
      return next;
    });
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
    } catch (_) { /* ignore */ } finally { setLoadingSessions(false); }
  }, []);

  useEffect(() => { refreshSessions(); }, [refreshSessions]);

  useEffect(() => {
    if (!selectedVendor) return;
    const tid = safeLeadId(selectedVendor);
    const found = vault.vendors.find((v) => safeLeadId(v) === tid);
    if (found && found !== selectedVendor) setSelectedVendor(found);
  }, [vault.vendors, selectedVendor]);

  const stream = useMasterStream({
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
    onSweepFinished: useCallback((payload) => {
      scanningRef.current = false;
      refreshSessions();
      scrapedFolders.refreshFolders();
      if (payload?.status === 'complete' || payload?.status === 'completed') {
        setMissionCompleteRun(payload);
        toast.success(`Master territory sweep complete: ${vault.metrics.total.toLocaleString()} leads saved.`);
      }
    }, [refreshSessions, scrapedFolders, vault.metrics.total])
  });
  scanningRef.current = stream.scanning;

  useEffect(() => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (query) next.set('q', query);
      else next.delete('q');
      if (city) next.set('city', city);
      else next.delete('city');
      if (country && country !== 'IN') next.set('country', country);
      else next.delete('country');
      return next;
    }, { replace: true });
  }, [query, city, country, setSearchParams]);

  const handleStartSweep = useCallback(async (subs, explicitZones, overrideParams = {}) => {
    const qRun = overrideParams.query ?? query;
    const locRun = overrideParams.city ?? city;
    const ccRun = String(overrideParams.country ?? country).toUpperCase();
    if (!qRun?.trim() || !locRun?.trim()) {
      toast.error(`Enter category and a ${masterZones.labels.level2} or ${masterZones.labels.level1}.`);
      return;
    }
    if (qRun !== query) setQuery(qRun);
    if (locRun !== city) setCity(locRun);
    if (ccRun !== country) setCountry(ccRun);
    const chosenZones = Array.isArray(explicitZones) && explicitZones.length > 0
      ? explicitZones
      : masterZones.selectedZoneNames || undefined;
    setActiveSubcategories(subs);
    try {
      hasExecutedRef.current = true;
      setUpgradeMessage('');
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
      const started = await stream.startSweep({
        query: qRun,
        location: locRun,
        country: ccRun,
        selectedZones: chosenZones,
        subcategories: subs,
        targetLeads: Number(overrideParams.targetLeads ?? targetLeads) || 0,
        locationMeta: overrideParams.locationMeta,
        sessionId: clientSid
      });
      if (started?.sessionId) activeSessionIdRef.current = started.sessionId;
      scrapedFolders.refreshFolders();
      toast.success(`Master sweep started: ${qRun} across ${started?.cityName || locRun}.`);
    } catch (err) {
      pendingSweepResetRef.current = false;
      scanningRef.current = false;
      if (err?.upgradeRequired) {
        setUpgradeMessage(err.message || 'Master execution requires an Enterprise plan.');
        return;
      }
      toast.error(err?.message || 'Master Fleet accepts only District or State searches.');
    }
  }, [query, city, country, targetLeads, masterZones, stream, vault, scrapedFolders]);

  const handleStopSweep = useCallback(async () => {
    try {
      const result = await stream.stopSweep();
      if (result?.ok === false) throw new Error(result.error || 'The server did not stop the Master sweep.');
      scanningRef.current = false;
      scrapedFolders.refreshFolders();
      toast('Master sweep paused. Progress saved to Folders.', { icon: '⏹️' });
    } catch (err) {
      toast.error(err?.message || 'Failed to stop the Master sweep. Check the connection and try again.');
    }
  }, [stream, scrapedFolders]);

  const handleResumeSweep = useCallback(async () => {
    try {
      const nextZoneIdx = stream.sweepProgress?.overallCompletedMandals || 0;
            const resumed = await stream.startSweep({
        query, location: city, country,
        selectedZones: masterZones.selectedZoneNames || undefined,
        subcategories: activeSubcategories,
        targetLeads: Number(targetLeads) || 0,
        startZoneIndex: nextZoneIdx,
        resumeSessionId: activeSessionIdRef.current || undefined
      });
      if (resumed?.sessionId) activeSessionIdRef.current = resumed.sessionId;
      toast.success('Resuming Master sweep…');
    } catch (err) {
      toast.error(err?.message || 'Failed to resume Master sweep.');
    }
  }, [query, city, country, targetLeads, masterZones, activeSubcategories, stream]);

  useEffect(() => {
    if (autoStartRef.current || searchParams.get('autoStart') !== '1') return;
    autoStartRef.current = true;
    let pending = null;
    try {
      const raw = sessionStorage.getItem('lp_pending_launch');
      if (raw) pending = JSON.parse(raw);
      sessionStorage.removeItem('lp_pending_launch');
    } catch (_) { /* ignore */ }
    const qUrl = pending?.query || searchParams.get('q') || '';
    const cUrl = pending?.city || searchParams.get('city') || '';
    const ccUrl = (pending?.country || searchParams.get('country') || country).toUpperCase();
    if (qUrl) setQuery(qUrl);
    if (cUrl) setCity(cUrl);
    if (ccUrl) setCountry(ccUrl);
    if (qUrl && cUrl) {
      handleStartSweep(pending?.subcategories, pending?.selectedZones, {
        query: qUrl, city: cUrl, country: ccUrl, locationMeta: pending?.locationMeta
      });
    }
  }, [searchParams, country, handleStartSweep]);

  const handleLoadFolderScope = useCallback(async (folderId, scope = {}) => {
    const detail = await scrapedFolders.loadFolderScope(folderId, scope);
    if (detail?.leads) {
      if (detail.folder?.query) setQuery(detail.folder.query);
      if (detail.folder?.city) setCity(detail.folder.city);
      if (detail.folder?.country) setCountry(detail.folder.country);
      activeSessionIdRef.current = '';
      vault.replaceLeads(detail.leads);
      setHasExecutedSearch(true);
      setActiveTab('leads');
      toast.success(`Loaded ${detail.leads.length} leads from "${detail.folder?.title || 'Folder'}"`);
    }
  }, [scrapedFolders, vault]);

  const autoFolderRef = useRef(false);
  useEffect(() => {
    if (autoFolderRef.current) return;
    const targetFolderId = searchParams.get('folderId') || searchParams.get('resumeFolder');
    if (!targetFolderId) return;

    autoFolderRef.current = true;
    handleLoadFolderScope(targetFolderId);
  }, [searchParams, handleLoadFolderScope]);

  const handleNewSearch = useCallback(() => {
    navigate('/');
  }, [navigate]);

  const isHeroMode = false;

  return (
    <div className="lp-canvas-bg lp-cockpit-shell lp-cockpit--classic">
      <CommandCenterHeader
        navigate={navigate} activeTab={activeTab} setActiveTab={setActiveTab}
        effectiveRuns={scrapedFolders.folders.length ? scrapedFolders.folders : sessions}
        isEngineReady={stream.sseStatus === 'open'} sseStatus={stream.sseStatus}
        isMaster={true} searchCountry={country} isHeroMode={isHeroMode}
        onResetToHero={handleNewSearch}
        onOpenFolders={() => setIsFoldersModalOpen(true)} foldersCount={scrapedFolders.folders.length}
      />

      {upgradeMessage && (
        <div style={{ margin: '12px 16px', padding: '14px 16px', borderRadius: 12, background: '#fff7ed', border: '1px solid #fed7aa', color: '#9a3412', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ fontWeight: 600 }}>{upgradeMessage}</span>
          <button type="button" onClick={() => setUpgradeMessage('')} style={{ border: 'none', background: 'transparent', color: '#9a3412', fontWeight: 700, cursor: 'pointer' }}>Dismiss</button>
        </div>
      )}
      <main className="lp-cockpit-main lp-cockpit-main--master">
        <div className="lp-cockpit-split">
        <div className="lp-cockpit-left">
          <div className="lp-cockpit-deck-classic">
            <CockpitMissionBar
              query={query} city={city} country={country}
              scanning={stream.scanning} stopping={stream.stopping}
              targetLeads={targetLeads} onChangeTargetLeads={setTargetLeads}
              searchOpen={cockpitSearchOpen} onToggleSearch={() => setCockpitSearchOpen((v) => !v)}
              onNewSearch={handleNewSearch} onStopSweep={handleStopSweep}
              onExportCsv={() => vault.exportCsv(`${query}_${city}_leads.csv`)} isMaster
              onPublishPage={() => openPublishContactsModal({ query, city, country, sessionId: activeSessionIdRef.current, leads: vault.filteredVendors })}
              searchBarSlot={
                <MasterOmniSearchBar
                  variant="inline" query={query} setQuery={setQuery} city={city} setCity={setCity}
                  country={country} setCountry={setCountry} scanning={stream.scanning} onStop={handleStopSweep}
                  onStart={(subs, payload) => { setCockpitSearchOpen(false); handleStartSweep(subs, undefined, payload); }}
                />
              }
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
              isMaster
            />

            <div className="lp-cockpit-stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(148px, 1fr))', gap: 10 }}>
              <StatTile
                label="Territory Leads"
                value={Math.max(vault.metrics.total, stream.scanning ? Number(stream.sweepProgress?.vendorsFound || 0) : 0)}
                sub={`${vault.metrics.filtered.toLocaleString()} matching filters`}
                icon={Users}
                tone="gold"
                pulse={stream.scanning}
              />
              <StatTile
                label="Phone Contacts"
                value={Math.max(vault.metrics.withPhone, stream.scanning ? Number(stream.sweepProgress?.phonesFound || 0) : 0)}
                sub={`${vault.metrics.phoneRate}% reach · ${vault.metrics.mobiles.toLocaleString()} Mob · ${vault.metrics.landlines.toLocaleString()} STD`}
                icon={Phone}
                tone="emerald"
              />
              <StatTile
                label="WhatsApp & Mobiles"
                value={Math.max(vault.metrics.mobiles, stream.scanning ? Number(stream.sweepProgress?.mobilesFound || 0) : 0)}
                sub={`${vault.metrics.whatsapps.toLocaleString()} direct chat links`}
                icon={MessageCircle}
                tone="sapphire"
              />
              <StatTile
                label="Emails & Websites"
                value={Math.max(vault.metrics.emails, stream.scanning ? Number(stream.sweepProgress?.emailsFound || 0) : 0)}
                sub={`${vault.metrics.websites.toLocaleString()} business websites indexed`}
                icon={Mail}
                tone="gold"
              />
            </div>
          </div>

            {activeTab === 'leads' ? (
              <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                <div className="lp-glass-subtle" style={{ padding: 12, flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                  <LeadsTableView
                    filters={filterState} updateFilter={handleFilterChange} onResetFilters={handleResetFilters}
                    filteredVendors={vault.filteredVendors} pageRows={vault.pageRows} syncNonce={vault.syncNonce}
                    currentPage={vault.currentPage} pageSize={vault.pageSize} pageCount={vault.pageCount}
                    setPage={vault.setCurrentPage} setPageSize={vault.setPageSize}
                    country={country} scanning={stream.scanning}
                    freshLeadIds={vault.freshLeadIds} phoneJustFoundIds={vault.phoneJustFoundIds}
                    setSelectedVendor={setSelectedVendor}
                    onSaveToFolder={() => setIsFoldersModalOpen(true)}
                    folders={scrapedFolders.folders} activeSelection={scrapedFolders.activeSelection}
                    onClearFolderSelection={() => { scrapedFolders.clearFolderSelection(); vault.clearVault(); }}
                    onQuickOpenFolder={(id) => handleLoadFolderScope(id, {})}
                    onOpenFoldersModal={() => setIsFoldersModalOpen(true)}
                    onDeepEnrichPage={async (rows) => {
                      const ids = (rows || []).map((r) => r.id).filter(Boolean);
                      if (ids.length === 0) return;
                      const res = await deepEnrichBatch(ids, stream.currentRun?.sessionId || null);
                      if (res?.queued > 0) {
                        toast.success(`Queued ${res.queued} leads for deep contact enrichment!`);
                      } else if (res?.updatedVendors?.length) {
                        for (const uv of res.updatedVendors) vault.ingestLead(uv);
                        toast.success(`Deep enriched ${res.updatedVendors.length} visible leads!`);
                      } else {
                        toast('Deep enrich finished.', { icon: 'ℹ️' });
                      }
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="lp-glass-subtle" style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <FolderArchive size={16} color="#d97706" /> Master Saved Runs ({sessions.length})
                  </h2>
                  <button type="button" onClick={refreshSessions} disabled={loadingSessions} style={{ padding: 6, borderRadius: 8, border: 'none', background: '#f8fafc', cursor: 'pointer' }}>
                    <RefreshCw size={14} />
                  </button>
                </div>
                {sessions.map((s) => (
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
                ))}
              </div>
            )}
        </div>
        <CockpitSystemSidebar
          extension={extension}
          scanning={stream.scanning}
          isMaster
        />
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
          const res = await scrapedFolders.resumeFolder(id);
          if (res?.sessionId) activeSessionIdRef.current = res.sessionId;
          setHasExecutedSearch(true);
          setActiveTab('leads');
          toast.success('Resumed sweep into folder.');
        }}
        onDeleteFolder={async (id) => {
          const r = await scrapedFolders.deleteFolder(id, { activeSessionId: activeSessionIdRef.current, query, city });
          if (r?.shouldClearCockpit) {
            if (stream.scanning) stream.stopSweep?.();
            activeSessionIdRef.current = '';
            vault.clearVault();
            setSelectedVendor(null);
          }
        }}
      />

      <CockpitDossierDrawer
        vendor={selectedVendor} country={country} onClose={() => setSelectedVendor(null)} enriching={enrichingVendor}
        onSaveToFolder={() => setIsFoldersModalOpen(true)}
        onDeepEnrich={async (v) => {
          setEnrichingVendor(true);
          try {
            const res = await deepEnrichVendor(v.id);
            if (res?.vendor) { vault.ingestLead(res.vendor); setSelectedVendor(res.vendor); toast.success('Dossier updated!'); }
          } catch (_) { toast.error('Deep extraction unavailable.'); } finally { setEnrichingVendor(false); }
        }}
      />

      <MissionCompleteDrawer
        isOpen={Boolean(missionCompleteRun)}
        leadsCount={vault.metrics.total}
        mobilesCount={vault.metrics.mobiles}
        whatsappCount={vault.metrics.whatsapps}
        onExportCsv={() => vault.exportCsv(`${query || 'master'}_${city || 'territory'}_leads.csv`)}
        onOpenFolder={() => setIsFoldersModalOpen(true)}
        onClose={() => setMissionCompleteRun(null)}
      />
      <MobileBottomNav
        mode="cockpit" tone="light" activeTab={activeTab} leadsCount={vault.metrics.total}
        onSelectTab={setActiveTab} onOpenFolders={() => setIsFoldersModalOpen(true)}
        onFocusSearch={() => { setCockpitSearchOpen(true); window.setTimeout(() => window.dispatchEvent(new Event('scraper:focus-search')), 60); }}
      />
      <AdminSitePopupHost isMaster />
    </div>
  );
}
