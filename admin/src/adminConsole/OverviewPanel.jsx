import React from 'react';
import {
  Activity, ArrowRight, Clock, Database, FolderOpen, Gauge, Plus, Radio,
  Server, ShieldCheck, Users, Zap
} from 'lucide-react';
import { IntakeChart } from './ConsoleCharts';
import { MetricCard } from './ConsolePrimitives';
import LeadsTable from './LeadsTable';
import { formatNumber, formatUptime, initials, marketFor, marketRows, percent, timeAgo } from './consoleData';

function DeckHead({ icon: Icon, kicker, title, action }) {
  return (
    <div className="ac-deck-head">
      <div>
        <span className="ac-deck-kicker"><Icon size={12} /> {kicker}</span>
        <h2>{title}</h2>
      </div>
      {action}
    </div>
  );
}

export default function OverviewPanel({
  telemetry, overview, countries, leads, sweeps, onlineUsers, newIds, clients, folders,
  onNavigate, streamConnected, onToggle, busyCode
}) {
  const vm = telemetry?.vaultMetrics || {};
  const metrics = overview?.metrics || {};
  const totalLeads = Number(vm.totalLeads ?? metrics.totalLeads) || 0;
  const totalPhones = Number(vm.totalPhones ?? metrics.totalPhones) || 0;
  const whatsapp = Number(vm.whatsappCount ?? metrics.whatsappCount) || 0;
  const phoneRate = percent(totalPhones, totalLeads);
  const rows = marketRows(countries);
  const activeSweeps = Array.isArray(sweeps) ? sweeps : [];
  const ram = overview?.ramMb || metrics.ramMb;
  const uptime = overview?.uptime || metrics.uptime;
  const marketCount = rows.filter((row) => row.enabled).length;
  const clientCount = Array.isArray(clients) ? clients.length : 0;
  const accountList = Array.isArray(clients) ? clients.slice(0, 3) : [];
  const folderList = Array.isArray(folders) ? folders.slice(0, 3) : [];
  const retainedLeads = (Array.isArray(folders) ? folders : []).reduce((sum, folder) => sum + (Number(folder.totalLeads || folder.leadCount) || 0), 0);

  return (
    <section className="ac-sec ac-deck" id="sec-overview" aria-labelledby="ac-overview-title">
      <div className="ac-deck-strip">
        <div className="ac-deck-title">
          <span className="ac-deck-kicker"><Zap size={12} /> Command deck</span>
          <h1 id="ac-overview-title">Every operation. One screen.</h1>
        </div>
        <div className="ac-deck-health">
          <span className={'ac-deck-pill' + (streamConnected ? ' is-live' : '')}><i /> {streamConnected ? 'Live stream' : 'Auto-refresh'}</span>
          <span className="ac-deck-pill"><Users size={12} /> {formatNumber(onlineUsers)} online</span>
          <span className="ac-deck-pill"><Server size={12} /> {ram ? ram + ' MB' : '—'}</span>
          <span className="ac-deck-pill"><Clock size={12} /> up {formatUptime(uptime)}</span>
        </div>
      </div>

      <div className="ac-kpi-grid ac-kpi-grid--deck">
        <MetricCard index={0} icon={Database} label="Total leads" value={formatNumber(totalLeads)} sub="Permanent vault records" tone="gold" />
        <MetricCard index={1} icon={Activity} label="Direct mobiles" value={formatNumber(totalPhones)} sub={phoneRate + '% phone coverage'} tone="cyan" progress={phoneRate} />
        <MetricCard index={2} icon={Radio} label="Live sweeps" value={formatNumber(activeSweeps.length)} sub={whatsapp ? formatNumber(whatsapp) + ' WhatsApp ready' : 'Engine standing by'} tone="emerald" />
        <MetricCard index={3} icon={Gauge} label="Markets on" value={marketCount + '/5'} sub={formatNumber(clientCount) + ' client accounts'} tone="ink" progress={(marketCount / 5) * 100} />
      </div>

      <div className="ac-deck-grid">
        <div className="ac-deck-panel ac-deck-chart"><IntakeChart leads={leads} /></div>

        <article className="ac-card ac-deck-panel ac-deck-markets">
          <DeckHead icon={Gauge} kicker="Sovereign coverage" title="Markets" action={<button type="button" className="ac-text-btn" onClick={() => onNavigate('markets')}>Manage <ArrowRight size={12} /></button>} />
          <div className="ac-mini-market-list">
            {rows.map((row) => (
              <div className={'ac-mini-market' + (row.enabled ? ' is-on' : '')} key={row.code}>
                <span className="ac-mini-market-flag">{row.flag}</span>
                <span className="ac-mini-market-name"><strong>{row.name}</strong><small>{row.code} · {formatNumber(row.leadsCount)} leads</small></span>
                <button
                  type="button"
                  className={'ac-mini-switch' + (row.enabled ? ' is-on' : '') + (busyCode === row.code ? ' is-busy' : '')}
                  onClick={() => onToggle?.(row.code, !row.enabled)}
                  disabled={busyCode === row.code}
                  aria-label={(row.enabled ? 'Disable ' : 'Enable ') + row.name}
                  aria-pressed={Boolean(row.enabled)}
                ><i /></button>
              </div>
            ))}
          </div>
          <div className="ac-deck-foot"><ShieldCheck size={12} /> Changes sync to Client and Master instantly</div>
        </article>

        <article className="ac-card ac-deck-panel ac-deck-leads">
          <DeckHead icon={Radio} kicker="Multi-user live stream (Zones · Engines · Sandboxes)" title={activeSweeps.length ? `Active User Operations (${activeSweeps.length})` : 'Live leads'} action={<button type="button" className="ac-text-btn" onClick={() => onNavigate('leads')}>Open all {formatNumber(leads.length)} <ArrowRight size={12} /></button>} />
          {activeSweeps.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
              {activeSweeps.slice(0, 4).map((sw) => (
                <div key={sw.sessionId} style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid rgba(217,119,6,0.25)', background: 'rgba(255,251,235,0.6)', fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{sw.query} · {sw.location} ({sw.country})</strong>
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#047857' }}>
                      User: {sw.ownerUserId || 'default'} · Zone {sw.completedZones}/{sw.totalZones} ({sw.progressPct}%) · ETA {sw.etaSec}s
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: '#475569', marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <span>Current Zone: <b>{sw.currentZone}</b></span>
                    {sw.searchSandboxId && <span>Sandbox: <code>{sw.searchSandboxId}</code></span>}
                    {sw.engines && Object.keys(sw.engines).length > 0 && (
                      <span>Engines: {Object.entries(sw.engines).map(([k, v]) => `${k}=${v}`).join(' · ')}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <LeadsTable leads={leads} newIds={newIds} limit={5} emptyCopy="Start a sweep in Client or Master; records land here in seconds." />
        </article>

        <div className="ac-deck-rail">
          <article className="ac-card ac-deck-panel ac-deck-mini">
            <DeckHead icon={Users} kicker="Access" title="Clients" action={<button type="button" className="ac-icon-text-btn" onClick={() => onNavigate('clients')}><Plus size={12} /> New</button>} />
            <div className="ac-deck-mini-stats">
              <span><strong>{formatNumber(clients?.length)}</strong><small>accounts</small></span>
              <span><strong>{formatNumber((clients || []).filter((c) => c.role === 'admin').length)}</strong><small>admins</small></span>
              <button type="button" className="ac-text-btn" onClick={() => onNavigate('clients')}>Manage <ArrowRight size={12} /></button>
            </div>
            <div className="ac-mini-list">
              {accountList.length ? accountList.map((client) => (
                <button type="button" className="ac-mini-row" key={client.id || client.email} onClick={() => onNavigate('clients')}>
                  <span className="ac-avatar ac-avatar--sm">{initials(client.name, client.email)}</span>
                  <span className="ac-mini-row-copy"><strong>{client.name || 'Unnamed client'}</strong><small>{client.email || client.loginEmail}</small></span>
                  <span className="ac-plan">{client.plan || 'enterprise'}</span>
                </button>
              )) : <div className="ac-mini-empty">No clients yet.</div>}
            </div>
          </article>

          <article className="ac-card ac-deck-panel ac-deck-mini">
            <DeckHead icon={FolderOpen} kicker="Retention" title="Vault" action={<button type="button" className="ac-text-btn" onClick={() => onNavigate('vault')}>Open <ArrowRight size={12} /></button>} />
            <div className="ac-deck-mini-stats">
              <span><strong>{formatNumber(folders?.length)}</strong><small>folders</small></span>
              <span><strong>{formatNumber(retainedLeads)}</strong><small>leads kept</small></span>
              <span><strong>{formatNumber(totalLeads)}</strong><small>records</small></span>
            </div>
            <div className="ac-mini-list">
              {folderList.length ? folderList.map((folder) => {
                const market = marketFor(folder.country);
                return (
                  <button type="button" className="ac-mini-row" key={folder.id || folder.title} onClick={() => onNavigate('vault')}>
                    <span className="ac-folder-dot" />
                    <span className="ac-mini-row-copy"><strong>{folder.title || folder.query || 'Untitled folder'}</strong><small>{market.flag} {folder.city || market.name} · {timeAgo(folder.updatedAt || folder.createdAt)}</small></span>
                    <span className="ac-vault-number">{formatNumber(folder.totalLeads || folder.leadCount || 0)}</span>
                  </button>
                );
              }) : <div className="ac-mini-empty">No retained folders yet.</div>}
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
