import React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { LayoutDashboard, FolderArchive, Share2, Webhook, Code2, Search } from 'lucide-react';
import HeroBrandLockup from './HeroBrandLockup';
import '../design/workspacePolish.css';

const QUICK_LINKS = [
  { to: '/command', label: 'Cockpit', icon: LayoutDashboard },
  { to: '/folders', label: 'Folders', icon: FolderArchive },
  { to: '/share', label: 'Share CSV', icon: Share2 },
  { to: '/crm', label: 'CRM', icon: Webhook },
  { to: '/api-docs', label: 'API', icon: Code2 }
];

/**
 * Shared viewport shell with a brand link to Search and optional workspace navigation.
 */
export default function SingleScreenShell({
  title = '',
  subtitle = '',
  badge = '',
  headerRight = null,
  showQuickNav = true,
  children
}) {
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <div
      className="ss-shell"
      style={{
        width: '100%',
        maxWidth: '100vw',
        boxSizing: 'border-box',
        height: '100dvh',
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        background: '#f8fafc',
        color: '#0b1220'
      }}
    >
      <header
        className="ss-shell-header"
        style={{
          width: '100%',
          boxSizing: 'border-box',
          minHeight: 54,
          flexShrink: 0,
          background: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '1 1 200px', overflow: 'hidden' }}>
          <Link to="/" className="ss-shell-brand" aria-label="Scraper search">
            <HeroBrandLockup compact />
          </Link>

          {(title || subtitle) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, marginLeft: 4 }}>
              <span style={{ color: '#cbd5e1', fontSize: 14 }}>/</span>
              <h1 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: '#0b1220', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {title}
              </h1>
              {badge && (
                <span style={{ fontSize: 10.5, fontWeight: 750, padding: '2px 8px', borderRadius: 999, background: '#fffbeb', color: '#92400e', border: '1px solid #fde68a', flexShrink: 0 }}>
                  {badge}
                </span>
              )}
              {subtitle && (
                <span className="hidden md:inline" style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  · {subtitle}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="ss-shell-actions">
          {showQuickNav && (
            <nav className="hidden lg:flex" aria-label="Workspace quick switch" style={{ alignItems: 'center', gap: 3, padding: 3, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              {QUICK_LINKS.map((item) => {
                const Icon = item.icon;
                const active = location.pathname.startsWith(item.to);
                return (
                  <button
                    key={item.to}
                    type="button"
                    onClick={() => navigate(item.to)}
                    style={{
                      height: 28,
                      padding: '0 9px',
                      borderRadius: 7,
                      border: active ? '1px solid #e2e8f0' : '1px solid transparent',
                      background: active ? '#ffffff' : 'transparent',
                      color: active ? '#0b1220' : '#475569',
                      fontSize: 11.5,
                      fontWeight: active ? 750 : 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: 'pointer'
                    }}
                  >
                    <Icon size={12} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          )}
          <button
            type="button"
            className="ss-quick-jump"
            aria-label="Quick navigation"
            onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
            title="Open Quick Navigation & Keyboard Shortcuts (Ctrl+K / Cmd+K)"
            style={{
              height: 32,
              padding: '0 9px',
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              background: '#f8fafc',
              color: '#334155',
              fontSize: 11.5,
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              cursor: 'pointer'
            }}
          >
            <Search size={12} />
            <span className="hidden sm:inline">Jump</span>
            <kbd style={{ fontSize: 10, padding: '1px 4px', borderRadius: 4, background: '#ffffff', border: '1px solid #cbd5e1', fontFamily: 'monospace' }}>⌘K</kbd>
          </button>
          {headerRight}
        </div>
      </header>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          width: '100%',
          boxSizing: 'border-box',
          overflowY: 'auto',
          overflowX: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          padding: '12px 16px'
        }}
      >
        <div
          className="ss-shell-content"
          style={{ width: '100%', maxWidth: 1328, minWidth: 0, boxSizing: 'border-box', margin: '0 auto', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
