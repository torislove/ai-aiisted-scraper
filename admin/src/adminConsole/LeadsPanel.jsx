import React, { useMemo, useState } from 'react';
import { Search, Download, Radio, X, Filter } from 'lucide-react';
import { PanelHeader, Pill, EmptyState } from './ConsolePrimitives';
import LeadsTable from './LeadsTable';
import { MARKETS, downloadCsv, formatNumber } from './consoleData';

const COUNTRY_FILTERS = [{ code: 'ALL', label: 'All markets', flag: '🌐' }, ...MARKETS];

export default function LeadsPanel({ leads, newIds, loading }) {
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState('ALL');
  const [onlyPhone, setOnlyPhone] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (leads || []).filter((lead) => {
      if (country !== 'ALL' && String(lead.country || '').toUpperCase() !== country) return false;
      if (onlyPhone && !lead.phone) return false;
      if (!q) return true;
      return [lead.name, lead.category, lead.city, lead.phone, lead.source]
        .some((value) => String(value || '').toLowerCase().includes(q));
    });
  }, [leads, query, country, onlyPhone]);

  const exportRows = filtered.map((lead) => ({
    Business: lead.name || '',
    Category: lead.category || '',
    City: lead.city || '',
    Country: lead.country || '',
    Phone: lead.phone || '',
    WhatsApp: lead.whatsapp ? 'Yes' : 'No',
    Source: lead.source || '',
    Arrived: lead.scrapedAt || lead.createdAt || ''
  }));

  return (
    <section className="ac-sec" id="sec-leads" aria-labelledby="ac-leads-title">
      <PanelHeader
        index={2}
        title="Live leads"
        description="The most recent records landing in the vault from every Client and Master sweep."
        action={<Pill tone="emerald" dot>Streaming</Pill>}
      />

      <div className="ac-card ac-panel-card">
        <div className="ac-toolbar">
          <div className="ac-search">
            <Search size={15} aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search business, phone, category or city…"
              aria-label="Search incoming leads"
            />
            {query ? (
              <button type="button" className="ac-search-clear" onClick={() => setQuery('')} aria-label="Clear search"><X size={13} /></button>
            ) : null}
          </div>
          <div className="ac-toolbar-actions">
            <button type="button" className={'ac-toggle' + (onlyPhone ? ' is-on' : '')} onClick={() => setOnlyPhone((v) => !v)} aria-pressed={onlyPhone}>
              <Filter size={13} /> Mobile only
            </button>
            <button type="button" className="ac-btn ac-btn--quiet" onClick={() => downloadCsv('incoming-leads.csv', exportRows)} disabled={!exportRows.length}>
              <Download size={14} /> Export
            </button>
          </div>
        </div>

        <div className="ac-filter-pills" role="group" aria-label="Filter by market">
          {COUNTRY_FILTERS.map((item) => (
            <button key={item.code} type="button" className={'ac-filter-pill' + (country === item.code ? ' is-active' : '')} onClick={() => setCountry(item.code)}>
              <span aria-hidden="true">{item.flag}</span> {item.label}
            </button>
          ))}
        </div>

        <div className="ac-result-line">
          <span><Radio size={13} /> {formatNumber(filtered.length)} of {formatNumber(leads?.length || 0)} recent records</span>
          {onlyPhone ? <span className="ac-result-flag">Direct mobiles only</span> : null}
        </div>

        {loading && !leads?.length ? (
          <div className="ac-skeleton-table" aria-label="Loading leads">
            {Array.from({ length: 5 }, (_, i) => <i key={i} />)}
          </div>
        ) : filtered.length ? (
          <LeadsTable leads={filtered} newIds={newIds} />
        ) : (
          <EmptyState
            title="No leads match this view"
            copy="Clear the search or switch market. The stream keeps running in the background."
          />
        )}
      </div>
    </section>
  );
}
