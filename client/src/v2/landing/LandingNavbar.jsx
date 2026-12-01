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
