import React from 'react';
import { RefreshCw, Clock3, LogOut, KeyRound } from 'lucide-react';
import { NAV_ITEMS, formatClock } from './consoleData';

export default function AdminTopbar({ active, lastSync, streamConnected, onRefresh, refreshing, onLogout, onChangePassword }) {
  const item = NAV_ITEMS.find((entry) => entry.id === active) || NAV_ITEMS[0];
  return (
    <header className="ac-top">
      <div className="ac-top-brand">
        <span className="ac-brand-mark ac-brand-mark--sm" aria-hidden="true">S</span>
        <span><strong>Admin</strong><small>console</small></span>
      </div>

      <div className="ac-top-copy">
        <div className="ac-breadcrumb"><span>Admin</span><i>/</i><strong>{item.label}</strong></div>
        <h2>{item.label}</h2>
      </div>

      <div className="ac-top-actions">
        <span className="ac-sync">
          <Clock3 size={13} />
          <span>{lastSync ? 'Synced ' + formatClock(lastSync) : 'Syncing…'}</span>
        </span>
        <span className={'ac-live-pill' + (streamConnected ? ' is-live' : '')}>
          <i /> {streamConnected ? 'Live stream' : 'Auto-refresh'}
        </span>
        <button type="button" className={'ac-refresh' + (refreshing ? ' is-spinning' : '')} onClick={onRefresh} disabled={refreshing} aria-label="Refresh admin data">
          <RefreshCw size={15} />
          <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
        </button>
        <button type="button" className="ac-refresh" onClick={onChangePassword} aria-label="Change admin password" title="Change password">
          <KeyRound size={15} />
          <span>Password</span>
        </button>
        <button type="button" className="ac-top-account ac-icon-btn" onClick={onLogout} aria-label="Sign out" title="Sign out">
          <LogOut size={16} />
        </button>
      </div>
    </header>
  );
}
