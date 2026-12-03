import React from 'react';
import {
  LayoutDashboard, Radio, Globe2, Users, Database, LogOut,
  ShieldCheck, Wifi, WifiOff, Circle, BellRing, Tag, Puzzle, KeyRound
} from 'lucide-react';
import { NAV_ITEMS, initials, formatUptime } from './consoleData';

const ICONS = {
  overview: LayoutDashboard,
  leads: Radio,
  markets: Globe2,
  clients: Users,
  vault: Database,
  popups: BellRing,
  pricing: Tag,
  extensions: Puzzle
};

export default function AdminSidebar({ active, onNavigate, counts, user, onLogout, onChangePassword, stream, health }) {
  const isLive = Boolean(stream?.connected);
  return (
    <aside className="ac-side">
      <div className="ac-brand">
        <span className="ac-brand-mark" aria-hidden="true">S</span>
        <span className="ac-brand-copy">
          <strong>Scraper<span>.co.in</span></strong>
          <small>Admin console</small>
        </span>
      </div>

      <div className="ac-side-label">Workspace</div>
      <nav className="ac-nav" aria-label="Admin sections">
        {NAV_ITEMS.map((item) => {
          const Icon = ICONS[item.id];
          const current = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={'ac-nav-item' + (current ? ' is-active' : '')}
              onClick={() => onNavigate(item.id)}
              aria-current={current ? 'page' : undefined}
            >
              <span className="ac-nav-icon"><Icon size={17} strokeWidth={1.9} /></span>
              <span className="ac-nav-copy">
                <strong>{item.label}</strong>
                <small>{item.kicker}</small>
              </span>
              {counts?.[item.id] !== undefined ? <span className="ac-nav-count">{counts[item.id]}</span> : null}
            </button>
          );
        })}
      </nav>

      <div className="ac-side-spacer" />

      <div className={'ac-health' + (isLive ? ' is-live' : '')}>
        <div className="ac-health-head">
          <span className="ac-health-icon">{isLive ? <Wifi size={14} /> : <WifiOff size={14} />}</span>
          <div>
            <strong>{isLive ? 'Streaming live' : 'Polling fallback'}</strong>
            <small>{isLive ? 'SSE telemetry connected' : 'Auto-refresh every 5 seconds'}</small>
          </div>
          <i className="ac-live-dot" aria-hidden="true" />
        </div>
        <div className="ac-health-grid">
          <span><small>Uptime</small><strong>{formatUptime(health?.uptime)}</strong></span>
          <span><small>Memory</small><strong>{health?.ramMb ? health.ramMb + ' MB' : '—'}</strong></span>
          <span><small>Engine</small><strong className="ac-health-ok"><Circle size={7} fill="currentColor" /> Online</strong></span>
        </div>
      </div>

      <div className="ac-user">
        <span className="ac-avatar">{initials(user?.name, user?.email)}</span>
        <span className="ac-user-copy">
          <strong>{user?.name || 'Administrator'}</strong>
          <small>{user?.email || 'admin session'}</small>
        </span>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <button type="button" className="ac-icon-btn" onClick={onChangePassword} title="Change password" aria-label="Change password" style={{ marginLeft: 0 }}>
            <KeyRound size={15} />
          </button>
          <button type="button" className="ac-icon-btn" onClick={onLogout} title="Sign out" aria-label="Sign out" style={{ marginLeft: 0 }}>
            <LogOut size={16} />
          </button>
        </span>
      </div>

      <div className="ac-side-foot">
        <ShieldCheck size={12} /> Sovereign admin · role protected
      </div>
    </aside>
  );
}

export function AdminMobileNav({ active, onNavigate, counts }) {
  return (
    <nav className="ac-mobile-nav" aria-label="Admin sections">
      {NAV_ITEMS.map((item) => {
        const Icon = ICONS[item.id];
        const current = active === item.id;
        return (
          <button key={item.id} type="button" className={'ac-mobile-item' + (current ? ' is-active' : '')} onClick={() => onNavigate(item.id)}>
            <span className="ac-mobile-icon">
              <Icon size={19} strokeWidth={1.9} />
              {counts?.[item.id] !== undefined && item.id === 'leads' ? <i className="ac-mobile-badge">{counts[item.id]}</i> : null}
            </span>
            <span>{item.label === 'Live leads' ? 'Leads' : item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
