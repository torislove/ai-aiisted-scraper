import React from 'react';
import { Phone, MessageCircle, MapPin, ArrowUpRight } from 'lucide-react';
import { formatNumber, marketFor, timeAgo } from './consoleData';
import { EmptyState } from './ConsolePrimitives';

export default function LeadsTable({ leads, newIds, limit, emptyCopy }) {
  const rows = (Array.isArray(leads) ? leads : []).slice(0, limit || leads?.length || 0);
  if (!rows.length) {
    return <EmptyState title="Waiting for the first lead" copy={emptyCopy || 'Start a sweep in Client or Master; records appear here within seconds.'} />;
  }
  return (
    <div className="ac-table ac-lead-table" role="table" aria-label="Incoming leads">
      <div className="ac-table-head" role="row">
        <span role="columnheader">Business</span>
        <span role="columnheader">Market</span>
        <span role="columnheader">Contact</span>
        <span role="columnheader" className="ac-col-source">Source</span>
        <span role="columnheader" className="ac-col-age">Arrived</span>
      </div>
      {rows.map((lead) => {
        const market = marketFor(lead.country);
        const fresh = newIds?.has?.(lead.id);
        return (
          <div className={'ac-table-row ac-lead-row' + (fresh ? ' is-fresh' : '')} role="row" key={lead.id || lead.name + lead.phone}>
            <div className="ac-lead-name" role="cell">
              <span className="ac-lead-avatar" aria-hidden="true">{(lead.name || '?').slice(0, 1).toUpperCase()}</span>
              <span className="ac-lead-copy">
                <strong>{lead.name || 'Unnamed business'}</strong>
                <small>{lead.category || 'General'} · {lead.entityType || 'establishment'}</small>
              </span>
              {fresh ? <span className="ac-new">NEW</span> : null}
            </div>
            <div className="ac-lead-market" role="cell">
              <span className="ac-market-flag">{market.flag}</span>
              <span>
                <strong>{market.code}</strong>
                <small><MapPin size={10} /> {lead.city || '—'}</small>
              </span>
            </div>
            <div className="ac-lead-contact" role="cell">
              {lead.phone ? (
                <a href={'tel:' + lead.phone} className="ac-phone">
                  <Phone size={12} /> {lead.phone}
                </a>
              ) : (
                <span className="ac-muted">No direct line</span>
              )}
              {lead.whatsapp ? <span className="ac-wa"><MessageCircle size={11} /> WhatsApp</span> : null}
            </div>
            <div className="ac-lead-source ac-col-source" role="cell">
              <span className="ac-source-pill">{String(lead.source || 'sweep').replace(/_/g, ' ')}</span>
            </div>
            <div className="ac-lead-age ac-col-age" role="cell">
              <span>{timeAgo(lead.scrapedAt || lead.createdAt)}</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </div>
          </div>
        );
      })}
      <div className="ac-table-foot">
        Showing {formatNumber(rows.length)} of {formatNumber(leads.length)} recent records
      </div>
    </div>
  );
}
