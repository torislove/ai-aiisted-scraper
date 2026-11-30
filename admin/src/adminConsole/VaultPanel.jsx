import React, { useMemo, useState } from 'react';
import { Search, Download, Database, Archive, ShieldCheck, X, ChevronDown } from 'lucide-react';
import { PanelHeader, Pill, EmptyState } from './ConsolePrimitives';
import { MARKETS, formatDate, formatNumber, marketFor } from './consoleData';

const STATUS = [
  { id: 'all', label: 'All folders' },
  { id: 'active', label: 'Active' },
  { id: 'archived', label: 'Client-deleted' }
];

export default function VaultPanel({ folders, loading, onExport }) {
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState('ALL');
  const [status, setStatus] = useState('all');
  const [showAll, setShowAll] = useState(false);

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
        description="Every sweep is retained permanently — even when a client deletes the folder from their workspace."
        action={<Pill tone="emerald"><ShieldCheck size={12} /> Immutable</Pill>}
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
                  <div className="ac-cell-right" role="cell">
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
