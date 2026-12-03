import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { LogIn, Folder, Menu, X, Download, ArrowLeft, Home } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { isMasterRuntime } from '../utils/editionSwitch';
import { requestEditionSwitch } from '@shared/utils/editionCompareHelpers';
import EditionSwitchPill from '@shared/ui/EditionSwitchPill';
import { canPromptPwaInstall, promptPwaInstall } from '@shared/utils/pwaRuntime';
import { useAuthSession } from '../auth';
import AccountMenu from '../components/AccountMenu';
import LiquidButton from '@shared/ui/LiquidButton';
import useIsMobileViewport from '@shared/hooks/useIsMobileViewport';
import { API_URL } from '@shared/utils/apiConfig';
import './landingNav.css';

const NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/command', label: 'Cockpit' },
  { href: '/folders', label: 'Folders' },
  { href: '/share', label: 'Share CSV' },
  { href: '/crm', label: 'CRM Sync' },
  { href: '/api-docs', label: 'API Docs' },
  { href: '/pricing', label: 'Pricing' }
];

export default function LandingNavbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const masterActive = isMasterRuntime();
  const session = useAuthSession();
  const isCompactNav = useIsMobileViewport(1023);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [serverHealthy, setServerHealthy] = useState(true);
  const [canInstallApp, setCanInstallApp] = useState(() => canPromptPwaInstall());

  useEffect(() => {
    const syncInstall = () => setCanInstallApp(canPromptPwaInstall());
    window.addEventListener('scraper:pwa-install-ready', syncInstall);
    window.addEventListener('scraper:pwa-install-consumed', syncInstall);
    return () => {
      window.removeEventListener('scraper:pwa-install-ready', syncInstall);
      window.removeEventListener('scraper:pwa-install-consumed', syncInstall);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const ping = () => {
      fetch(`${API_URL}/health`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : { ok: false, healthy: false }))
        .then((d) => { if (alive) setServerHealthy(Boolean(d?.ok && d?.healthy !== false)); })
        .catch(() => { if (alive) setServerHealthy(false); });
    };
    ping();
    const id = setInterval(ping, 30000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const isActiveLink = (href) => (href === '/' ? location.pathname === '/' : location.pathname.startsWith(href));

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setMobileMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);


  // Same account, same session: the pill moves the operator between the City
  // Cockpit (Client) and the Territory Fleet (Master) without a second login.
  const switchEdition = (target) => {
    setMobileMenuOpen(false);
    requestEditionSwitch(target, { country: 'IN' });
  };

  return (
    <>
      <header className={isCompactNav ? 'ln-nav ln-nav--mobile' : 'ln-nav'}>
        <div className="ln-nav__inner">
          <div className="ln-brand" style={{ gap: 8 }}>
          {location.pathname !== '/' && (
            <>
              <button
                type="button"
                onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
                aria-label="Go back"
                style={{
                  height: 32,
                  padding: '0 9px',
                  borderRadius: 8,
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  color: '#0b1220',
                  fontSize: 11.5,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: 'pointer'
                }}
              >
                <ArrowLeft size={13} /> Back
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                aria-label="Home"
                style={{
                  height: 32,
                  padding: '0 9px',
                  borderRadius: 8,
                  border: '1px solid #0b1220',
                  background: '#0b1220',
                  color: '#ffffff',
                  fontSize: 11.5,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: 'pointer'
                }}
              >
                <Home size={13} /> Home
              </button>
            </>
          )}
          <Link to="/#overview" className="ln-logo" aria-label="Scraper.co.in home">
            <BrandLogo size={isCompactNav ? 24 : 28} variant="compact" theme="light" />
          </Link>
        </div>

        {isCompactNav ? (
          <div className="ln-actions">
            {canInstallApp && (
              <button
                type="button"
                className="ln-install-btn"
                onClick={() => promptPwaInstall()}
                title="Install Scraper App"
              >
                <Download size={13} />
                <span>App</span>
              </button>
            )}
            {session?.token ? (
              <AccountMenu variant={masterActive ? 'master' : 'client'} />
            ) : (
              <LiquidButton size="sm" variant="primary" icon={LogIn} onClick={() => navigate('/login')}>
                Sign in
              </LiquidButton>
            )}
            <button
              type="button"
              className="ln-icon"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        ) : (
          <>
            <nav className="ln-links" aria-label="Primary navigation">
              {NAV_LINKS.map((item) => (
                <button
                  key={item.href}
                  type="button"
                  className={`ln-link${isActiveLink(item.href) ? ' is-active' : ''}`}
                  onClick={() => navigate(item.href)}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            <div className="ln-actions">
              <button
                type="button"
                className="ln-kbd-btn"
                onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
                title="Quick Jump & Keyboard Shortcuts (Ctrl+K / Cmd+K)"
                aria-label="Keyboard shortcuts menu"
                style={{
                  height: 30,
                  padding: '0 8px',
                  borderRadius: 8,
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  color: '#334155',
                  fontSize: 11,
                  fontWeight: 700,
                  alignItems: 'center',
                  gap: 4,
                  cursor: 'pointer'
                }}
              >
                <kbd style={{ fontSize: 10.5, fontFamily: 'monospace' }}>⌘K</kbd>
              </button>
              <span
                className={`ln-health ${serverHealthy ? 'is-healthy' : 'is-offline'}`}
                title={serverHealthy ? 'Server Online' : 'Server Offline'}
              >
                <span className="ln-health__dot" />
                <span className="ln-health__label">{serverHealthy ? 'Online' : 'Offline'}</span>
              </span>
              {canInstallApp && (
                <button
                  type="button"
                  className="ln-install-btn"
                  onClick={() => promptPwaInstall()}
                  title="Install Desktop / Android App (PWA)"
                  aria-label="Install App"
                >
                  <Download size={13} />
                  <span className="ln-install-label">App</span>
                </button>
              )}
              <EditionSwitchPill theme="light" isMaster={masterActive} onRequestSwitch={switchEdition} />
              {session?.token ? (
                <AccountMenu variant={masterActive ? 'master' : 'client'} />
              ) : (
                <LiquidButton size="sm" variant="primary" icon={LogIn} onClick={() => navigate('/login')}>
                  Sign in
                </LiquidButton>
              )}
            </div>
          </>
        )}
        </div>

        {isCompactNav && mobileMenuOpen && (
          <>
            <button
              type="button"
              className="ln-scrim"
              aria-label="Close navigation menu"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="ln-mobile-menu" role="menu">
              <div className="ln-mobile-grid">
                {NAV_LINKS.map((item) => (
                  <button
                    key={item.href}
                    type="button"
                    role="menuitem"
                    className={`ln-mobile-link${isActiveLink(item.href) ? ' is-active' : ''}`}
                    onClick={() => { setMobileMenuOpen(false); navigate(item.href); }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="ln-mobile-row" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <EditionSwitchPill theme="light" isMaster={masterActive} onRequestSwitch={switchEdition} />
              </div>
              <div className="ln-mobile-row">
                <button
                  type="button"
                  className="ln-mobile-action"
                  onClick={() => { setMobileMenuOpen(false); navigate('/folders'); }}
                >
                  <Folder size={15} /> Folders
                </button>
                {canInstallApp && (
                  <button
                    type="button"
                    className="ln-mobile-action"
                    onClick={() => { setMobileMenuOpen(false); promptPwaInstall(); }}
                  >
                    <Download size={15} /> Install App
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </header>
    </>
  );
}
