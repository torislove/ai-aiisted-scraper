import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Search, LogIn, Layers, Folder, Menu, X } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { isMasterRuntime, navigateUnifiedUrl } from '../utils/editionSwitch';
import { useAuthSession } from '../auth';
import AccountMenu from '../components/AccountMenu';
import LiquidButton from '@shared/ui/LiquidButton';
import CategoryAtlasDrawer from '@shared/cockpit/CategoryAtlasDrawer';
import EditionSwitchPill from '@shared/ui/EditionSwitchPill';
import EditionCompareModal from '@shared/ui/EditionCompareModal';
import { shouldSkipEditionModal, buildEditionSwitchUrl } from '@shared/utils/editionCompareHelpers';
import useIsMobileViewport from '@shared/hooks/useIsMobileViewport';

const ANCHOR_LINKS = [
  { href: '/#overview', hash: '#overview', label: 'Search' },
  { href: '/#live-proof', hash: '#live-proof', label: 'Live Preview' },
  { href: '/#markets', hash: '#markets', label: '5 Markets' },
  { href: '/#how-it-works', hash: '#how-it-works', label: 'How It Works' },
  { href: '/#compliance', hash: '#compliance', label: 'Compliance' },
  { href: '/#editions', hash: '#editions', label: 'Editions' }
];

export default function LandingNavbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const masterActive = isMasterRuntime();
  const session = useAuthSession();
  const isMobile = useIsMobileViewport(767);
  const [atlasOpen, setAtlasOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [switchModalTarget, setSwitchModalTarget] = useState(null);

  const handleRequestSwitch = (target) => {
    const current = masterActive ? 'master' : 'client';
    if (target !== current && shouldSkipEditionModal()) {
      void navigateUnifiedUrl(buildEditionSwitchUrl(target, {}));
      return;
    }
    setSwitchModalTarget(target);
  };

  const activeHash = location.hash || (location.pathname === '/' ? '#overview' : '');

  return (
    <>
      {isMobile ? (
        <header
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 60,
            padding: '8px 12px',
            background: 'rgba(255, 255, 255, 0.94)',
            backdropFilter: 'blur(24px) saturate(180%)',
            borderBottom: '1px solid rgba(217, 119, 6, 0.24)',
            boxShadow: 'var(--lp-shadow-1)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Link to="/#overview" style={{ textDecoration: 'none', flexShrink: 0 }}>
              <BrandLogo size={28} variant="compact" />
            </Link>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {session?.token ? (
                <AccountMenu variant={masterActive ? 'master' : 'client'} />
              ) : (
                <LiquidButton size="sm" variant="gold" icon={LogIn} onClick={() => navigate('/login')} style={{ height: 34, padding: '0 11px', fontSize: 11.5, borderRadius: 10 }}>
                  Sign In
                </LiquidButton>
              )}
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Toggle navigation menu"
                style={{ width: 36, height: 36, borderRadius: 10, border: '1px solid rgba(217,119,6,0.34)', background: '#fffbeb', color: '#92400e', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              >
                {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
              </button>
            </div>
          </div>

          {mobileMenuOpen && (
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(217,119,6,0.18)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <EditionSwitchPill isMaster={masterActive} onRequestSwitch={handleRequestSwitch} />
                <LiquidButton size="sm" variant="glass-gold" icon={Folder} onClick={() => { setMobileMenuOpen(false); navigate('/folders'); }} style={{ minHeight: 36, padding: '0 12px', fontSize: 12, borderRadius: 10 }}>
                  Folders
                </LiquidButton>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                {ANCHOR_LINKS.map((item) => (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => { setMobileMenuOpen(false); navigate(item.href); }}
                    style={{ minHeight: 38, borderRadius: 10, border: '1px solid #e2e8f0', background: activeHash === item.hash ? '#fffbeb' : '#f8fafc', padding: '0 10px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: activeHash === item.hash ? '#92400e' : '#334155' }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => { setMobileMenuOpen(false); setAtlasOpen(true); }}
                  style={{ minHeight: 40, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 10, background: '#0284c7', color: '#ffffff', fontSize: 12, fontWeight: 700, border: 'none', cursor: 'pointer' }}
                >
                  <Layers size={14} /> Services vs Stores
                </button>
                <button
                  type="button"
                  onClick={() => { setMobileMenuOpen(false); window.dispatchEvent(new CustomEvent('open-command-palette')); }}
                  style={{ minHeight: 40, padding: '0 12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 10, background: '#fffbeb', color: '#92400e', fontSize: 12, fontWeight: 700, border: '1px solid rgba(217,119,6,0.32)', cursor: 'pointer' }}
                >
                  <Search size={14} /> Quick Jump
                </button>
              </div>
            </div>
          )}
        </header>
      ) : (
        <header
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 60,
            minHeight: 62,
            padding: '8px 18px',
            background: 'rgba(255, 255, 255, 0.92)',
            backdropFilter: 'blur(24px) saturate(180%)',
            borderBottom: '1px solid rgba(217, 119, 6, 0.24)',
            boxShadow: 'var(--lp-shadow-1)',
            display: 'grid',
            gridTemplateColumns: 'auto minmax(0, 1fr) auto',
            alignItems: 'center',
            gap: 12
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
            <Link to="/#overview" style={{ textDecoration: 'none', flexShrink: 0 }}>
              <BrandLogo size={30} variant="compact" />
            </Link>
            <EditionSwitchPill isMaster={masterActive} onRequestSwitch={handleRequestSwitch} />
          </div>

          <nav
            aria-label="Landing Sections"
            className="no-scrollbar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 7,
              overflowX: 'auto',
              padding: '2px 6px 5px',
              minWidth: 0
            }}
          >
            {ANCHOR_LINKS.map((item) => {
              const isActive = activeHash === item.hash;
              return (
                <LiquidButton
                  key={item.href}
                  size="sm"
                  variant={isActive ? 'gold' : 'glass-gold'}
                  onClick={() => navigate(item.href)}
                  style={{ height: 32, padding: '0 12px', fontSize: 11.5, borderRadius: 10, flexShrink: 0 }}
                >
                  {item.label}
                </LiquidButton>
              );
            })}
            <LiquidButton
              size="sm"
              variant="sapphire"
              icon={Layers}
              onClick={() => setAtlasOpen(true)}
              title="Inspect Services vs. Product Stores & Malls animated tree across all 5 markets"
              style={{ height: 32, padding: '0 13px', fontSize: 11.5, borderRadius: 10, flexShrink: 0 }}
            >
              Services vs Stores
            </LiquidButton>
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <LiquidButton
              size="sm"
              variant="glass-gold"
              icon={Folder}
              onClick={() => navigate('/folders')}
              title="My Saved Folders"
              style={{ height: 32, padding: '0 11px', fontSize: 11.5, borderRadius: 10 }}
            >
              Folders
            </LiquidButton>

            <LiquidButton
              size="sm"
              variant="glass-gold"
              icon={Search}
              onClick={() => window.dispatchEvent(new CustomEvent('open-command-palette'))}
              title="Command Palette (Ctrl+K)"
              style={{ height: 32, padding: '0 10px', fontSize: 11, borderRadius: 10 }}
            >
              ⌘K
            </LiquidButton>

            {session?.token ? (
              <AccountMenu variant={masterActive ? 'master' : 'client'} />
            ) : (
              <LiquidButton
                size="sm"
                variant="gold"
                icon={LogIn}
                onClick={() => navigate('/login')}
                style={{ height: 32, padding: '0 13px', fontSize: 11.5, borderRadius: 10 }}
              >
                Sign In
              </LiquidButton>
            )}
          </div>
        </header>
      )}
      <CategoryAtlasDrawer isOpen={atlasOpen} onClose={() => setAtlasOpen(false)} />
      <EditionCompareModal
        isOpen={Boolean(switchModalTarget)}
        currentEdition={masterActive ? 'master' : 'client'}
        targetEdition={switchModalTarget || (masterActive ? 'client' : 'master')}
        onClose={() => setSwitchModalTarget(null)}
      />
    </>
  );
}
