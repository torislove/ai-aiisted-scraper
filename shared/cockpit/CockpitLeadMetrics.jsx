import React from 'react';
import { Users, MessageCircle, Phone, Mail } from 'lucide-react';
import StatTile from '../ui/StatTile';
import ClusterPcMetricsStrip from './ClusterPcMetricsStrip';

export default function CockpitLeadMetrics({ metrics, scanning, progress, expanded, onToggle }) {
  return (
    <>
      <ClusterPcMetricsStrip />
      <button type="button" data-guide-target="lead-metrics" onClick={onToggle} aria-expanded={expanded} style={{ alignSelf: 'flex-start', margin: '0 0 8px', padding: '5px 9px', border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff', color: '#475569', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>
        {expanded ? 'Hide lead metrics' : 'Show lead metrics'}
      </button>
      {expanded && <div className="lp-cockpit-stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(148px, 1fr))', gap: 10 }}>
        <StatTile label="Extracted Leads" value={Math.max(metrics.total, scanning ? Number(progress?.vendorsFound || 0) : 0)} sub={`${metrics.filtered.toLocaleString()} matching filters`} icon={Users} tone="gold" pulse={scanning} />
        <StatTile label="Phone Contacts" value={Math.max(metrics.withPhone, scanning ? Number(progress?.phonesFound || 0) : 0)} sub={`${metrics.phoneRate}% reach · ${metrics.mobiles.toLocaleString()} Mob · ${metrics.landlines.toLocaleString()} STD`} icon={Phone} tone="emerald" />
        <StatTile label="WhatsApp & Mobiles" value={Math.max(metrics.mobiles, scanning ? Number(progress?.mobilesFound || 0) : 0)} sub={`${metrics.whatsapps.toLocaleString()} direct chat links`} icon={MessageCircle} tone="sapphire" />
        <StatTile label="Emails & Websites" value={Math.max(metrics.emails, scanning ? Number(progress?.emailsFound || 0) : 0)} sub={`${metrics.websites.toLocaleString()} business websites indexed`} icon={Mail} tone="gold" />
      </div>}
    </>
  );
}
