import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { LogIn, Folder, Menu, X, Download } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { isMasterRuntime } from '../utils/editionSwitch';
import { requestEditionSwitch } from '@shared/utils/editionCompareHelpers';
import EditionSwitchPill from '@shared/ui/EditionSwitchPill';
import UiThemeToggle from '@shared/ui/UiThemeToggle';
import { canPromptPwaInstall, promptPwaInstall } from '@shared/utils/pwaRuntime';
import { useAuthSession } from '../auth';
import AccountMenu from '../components/AccountMenu';
import LiquidButton from '@shared/ui/LiquidButton';
import useIsMobileViewport from '@shared/hooks/useIsMobileViewport';
import { API_URL } from '@shared/utils/apiConfig';
import './landingNav.css';

const NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/why-us', label: 'Why Us' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/extensions', label: 'Extensions' },
  { href: '/api-docs', label: 'API Docs' }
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
        <div className="ln-brand">
          <Link to="/#overview" className="ln-logo" aria-label="Scraper.co.in home">
            <BrandLogo size={isCompactNav ? 24 : 28} variant="compact" theme="dark" />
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
              <span
                className={`ln-health ${serverHealthy ? 'is-healthy' : 'is-offline'}`}
                title={serverHealthy ? 'Healthy Server' : 'Unhealthy Server'}
              >
                <span className="ln-health__dot" />
                <span className="ln-health__label">{serverHealthy ? 'Healthy Server' : 'Server Offline'}</span>
              </span>
              {canInstallApp && (
                <button
                  type="button"
                  className="ln-install-btn"
                  onClick={() => promptPwaInstall()}
                  title="Install Scraper as Windows / Desktop App"
                >
                  <Download size={13} />
                  <span>Install App</span>
                </button>
              )}
              <UiThemeToggle docked compact surface="dark" />
              <EditionSwitchPill theme="dark" isMaster={masterActive} onRequestSwitch={switchEdition} />
              <button
                type="button"
                className="ln-folder"
                onClick={() => navigate('/folders')}
                aria-label="Saved folders"
                title="Saved folders"
              >
                <Folder size={15} />
                <span>Folders</span>
              </button>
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
                <EditionSwitchPill theme="dark" isMaster={masterActive} onRequestSwitch={switchEdition} />
                <UiThemeToggle docked surface="dark" />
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
