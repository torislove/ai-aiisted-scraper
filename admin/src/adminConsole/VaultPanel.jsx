import React, { useMemo, useState } from 'react';
import { Search, Download, Database, Archive, ShieldCheck, X, ChevronDown, Send, RefreshCw } from 'lucide-react';
import { PanelHeader, Pill, EmptyState } from './ConsolePrimitives';
import { MARKETS, formatDate, formatNumber, marketFor } from './consoleData';

const STATUS = [
  { id: 'all', label: 'All folders' },
  { id: 'active', label: 'Active' },
  { id: 'archived', label: 'Client-deleted' }
];

export default function VaultPanel({ folders, sweeps = [], loading, onExport, onSyncVault, onPushFolder }) {
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState('ALL');
  const [status, setStatus] = useState('all');
  const [showAll, setShowAll] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pushTargetFolder, setPushTargetFolder] = useState(null);
  const [pushMode, setPushMode] = useState('session');
  const [targetSessionId, setTargetSessionId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [pushing, setPushing] = useState(false);

  const handleSyncClick = async () => {
    if (!onSyncVault || syncing) return;
    setSyncing(true);
    try { await onSyncVault(); } finally { setSyncing(false); }
  };

  const handlePushSubmit = async (e) => {
    e.preventDefault();
    if (!pushTargetFolder || !onPushFolder || pushing) return;
    setPushing(true);
    try {
      const ok = await onPushFolder(pushTargetFolder, {
        targetType: pushMode,
        targetSessionId: pushMode === 'session' ? (targetSessionId || sweeps[0]?.sessionId || '') : undefined,
        webhookUrl: pushMode === 'webhook' ? webhookUrl : undefined,
        organic: true
      });
      if (ok) setPushTargetFolder(null);
    } finally {
      setPushing(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (folders || []).filter((folder) => {
      if (country !== 'ALL' && String(folder.country || '').toUpperCase() !== country) return false;
      if (status === 'active' && folder.userArchived) return false;
      if (status === 'archived' && !folder.userArchived) return false;
      if (!q) return true;
      return [folder.title, folder.query, folder.city].some((value) => String(value || '').toLowerCase().includes(q));
    });
  }, [folders, query, country, status]);

  const visible = showAll ? filtered : filtered.slice(0, 8);
  const totalLeads = (folders || []).reduce((sum, folder) => sum + Number(folder.totalLeads || folder.leadCount || 0), 0);
  const archived = (folders || []).filter((folder) => folder.userArchived).length;

  return (
    <section className="ac-sec" id="sec-vault" aria-labelledby="ac-vault-title">
      <PanelHeader
        index={5}
        title="Data vault"
        description="Every sweep is retained permanently — sync all server folders or organically push leads to active sessions & webhooks."
        action={(
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="ac-icon-text-btn" onClick={handleSyncClick} disabled={syncing}>
              <RefreshCw size={12} /> {syncing ? 'Syncing…' : 'Sync All to Vault'}
            </button>
            <Pill tone="emerald"><ShieldCheck size={12} /> Immutable</Pill>
          </div>
        )}
      />

      <div className="ac-vault-stats">
        <div><span><Database size={15} /></span><strong>{formatNumber(folders?.length)}</strong><small>Saved folders</small></div>
        <div><span><Archive size={15} /></span><strong>{formatNumber(archived)}</strong><small>Client-deleted</small></div>
        <div><span><ShieldCheck size={15} /></span><strong>{formatNumber(totalLeads)}</strong><small>Retained leads</small></div>
      </div>

      <div className="ac-card ac-panel-card">
        <div className="ac-toolbar">
          <div className="ac-search">
            <Search size={15} aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search folder, query or city…" aria-label="Search vault folders" />
            {query ? <button type="button" className="ac-search-clear" onClick={() => setQuery('')} aria-label="Clear search"><X size={13} /></button> : null}
          </div>
          <div className="ac-toolbar-actions">
            <select className="ac-select" value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Filter by market">
              <option value="ALL">All markets</option>
              {MARKETS.map((market) => <option key={market.code} value={market.code}>{market.name}</option>)}
            </select>
            <select className="ac-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
              {STATUS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </div>
        </div>

        {pushTargetFolder ? (
          <form onSubmit={handlePushSubmit} style={{ marginBottom: 12, padding: 12, borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: 12, color: '#92400e' }}>Push “{pushTargetFolder.title || pushTargetFolder.query}”:</strong>
            <select className="ac-select" value={pushMode} onChange={(e) => setPushMode(e.target.value)}>
              <option value="session">Organic Drip → Active Sweep Session</option>
              <option value="webhook">Push → Custom Webhook URL</option>
            </select>
            {pushMode === 'session' ? (
              sweeps.length > 0 ? (
                <select className="ac-select" value={targetSessionId || sweeps[0]?.sessionId || ''} onChange={(e) => setTargetSessionId(e.target.value)}>
                  {sweeps.map((s) => <option key={s.sessionId} value={s.sessionId}>{s.query || s.sessionId} ({s.city || s.location || 'live'})</option>)}
                </select>
              ) : (
                <input className="ac-select" value={targetSessionId} onChange={(e) => setTargetSessionId(e.target.value)} placeholder="Target sessionId (e.g. sweep_...)" required style={{ minWidth: 210 }} />
              )
            ) : (
              <input className="ac-select" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="https://your-crm-or-webhook.com/hook" required style={{ minWidth: 240 }} />
            )}
            <button type="submit" className="ac-icon-text-btn" disabled={pushing} style={{ background: '#0b1220', color: '#ffffff', borderColor: '#0b1220' }}>
              <Send size={12} /> {pushing ? 'Pushing…' : 'Push Leads'}
            </button>
            <button type="button" className="ac-icon-text-btn" onClick={() => setPushTargetFolder(null)}>Cancel</button>
          </form>
        ) : null}

        {loading && !folders?.length ? (
          <div className="ac-skeleton-table">{Array.from({ length: 5 }, (_, i) => <i key={i} />)}</div>
        ) : visible.length ? (
          <div className="ac-table ac-vault-table" role="table" aria-label="Vault folders">
            <div className="ac-table-head ac-vault-grid" role="row">
              <span role="columnheader">Folder</span>
              <span role="columnheader">Market</span>
              <span role="columnheader">Leads</span>
              <span role="columnheader" className="ac-col-mobile">Mobiles</span>
              <span role="columnheader" className="ac-col-wa">WhatsApp</span>
              <span role="columnheader" className="ac-col-updated">Updated</span>
              <span role="columnheader" className="ac-cell-right">Export</span>
            </div>
            {visible.map((folder) => {
              const market = marketFor(folder.country);
              return (
                <div className="ac-table-row ac-vault-grid" role="row" key={folder.id || folder.title}>
                  <div className="ac-folder-cell" role="cell">
                    <span className={'ac-folder-dot' + (folder.userArchived ? ' is-archived' : '')} />
                    <span>
                      <strong>{folder.title || folder.query || 'Untitled folder'}</strong>
                      <small>{folder.userArchived ? 'Retained after client deletion' : folder.status === 'running' ? 'Sweep in progress' : 'Vault complete'}</small>
                    </span>
                  </div>
                  <div className="ac-vault-market" role="cell"><span>{market.flag}</span> {folder.city || market.name} <small>{market.code}</small></div>
                  <div className="ac-vault-number" role="cell">{formatNumber(folder.totalLeads || folder.leadCount || 0)}</div>
                  <div className="ac-vault-number ac-col-mobile" role="cell">{formatNumber(folder.mobileCount || folder.phoneCount || 0)}</div>
                  <div className="ac-vault-number ac-col-wa" role="cell">{formatNumber(folder.whatsappCount || 0)}</div>
                  <div className="ac-col-updated ac-vault-date" role="cell">{formatDate(folder.updatedAt || folder.createdAt)}</div>
                  <div className="ac-cell-right" role="cell" style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                    <button type="button" className="ac-icon-text-btn" onClick={() => { setPushTargetFolder(folder); if (!targetSessionId && sweeps[0]?.sessionId) setTargetSessionId(sweeps[0].sessionId); }} title={'Push ' + (folder.title || 'folder') + ' leads'}>
                      <Send size={12} /> Push
                    </button>
                    <button type="button" className="ac-icon-text-btn" onClick={() => onExport(folder)} title={'Export ' + (folder.title || 'folder') + ' as CSV'}>
                      <Download size={13} /> CSV
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState title="No folders match" copy="Adjust the market or status filter to see retained sweeps." icon={Database} />
        )}

        {filtered.length > 8 ? (
          <div className="ac-show-more">
            <button type="button" className="ac-text-btn" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Show fewer' : 'Show all ' + formatNumber(filtered.length) + ' folders'} <ChevronDown size={13} style={{ transform: showAll ? 'rotate(180deg)' : 'none' }} />
            </button>
          </div>
        ) : null}
      </div>

      <div className="ac-retention-note">
        <ShieldCheck size={14} />
        <span>Deleting a folder in Client or Master never deletes records. Retention is enforced at the vault layer.</span>
      </div>
    </section>
  );
}
