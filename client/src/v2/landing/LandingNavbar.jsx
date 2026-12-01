import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { LogIn, Folder, Menu, X } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { isMasterRuntime } from '../utils/editionSwitch';
import { requestEditionSwitch } from '@shared/utils/editionCompareHelpers';
import EditionSwitchPill from '@shared/ui/EditionSwitchPill';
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
  const isMobile = useIsMobileViewport(767);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [serverHealthy, setServerHealthy] = useState(true);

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
      <header className={isMobile ? 'ln-nav ln-nav--mobile' : 'ln-nav'}>
        <div className="ln-brand">
          <Link to="/#overview" className="ln-logo" aria-label="Scraper.co.in home">
            <BrandLogo size={isMobile ? 24 : 28} variant="compact" theme="dark" />
          </Link>
        </div>

        {isMobile ? (
          <div className="ln-actions">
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
                title={serverHealthy ? 'Healthy Server' : 'Unhealthy Server'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 10px',
                  borderRadius: 999,
                  background: serverHealthy ? 'rgba(56,189,248,0.14)' : 'rgba(239,68,68,0.16)',
                  border: `1px solid ${serverHealthy ? 'rgba(56,189,248,0.38)' : 'rgba(239,68,68,0.45)'}`,
                  color: serverHealthy ? '#7dd3fc' : '#fca5a5',
                  fontSize: 11.5,
                  fontWeight: 750,
                  whiteSpace: 'nowrap'
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: serverHealthy ? '#38bdf8' : '#ef4444',
                    boxShadow: serverHealthy ? '0 0 10px #38bdf8' : '0 0 8px #ef4444',
                    animation: serverHealthy ? 'pulse 1.8s ease-in-out infinite' : 'none'
                  }}
                />
                <span>{serverHealthy ? 'Healthy Server' : 'Unhealthy Server'}</span>
              </span>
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

        {isMobile && mobileMenuOpen && (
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
              <div className="ln-mobile-row" style={{ alignItems: 'center' }}>
                <EditionSwitchPill isMaster={masterActive} onRequestSwitch={switchEdition} />
              </div>
              <div className="ln-mobile-row">
                <button
                  type="button"
                  className="ln-mobile-action"
                  onClick={() => { setMobileMenuOpen(false); navigate('/folders'); }}
                >
                  <Folder size={15} /> Folders
                </button>
              </div>
            </div>
          </>
        )}
      </header>
    </>
  );
}
