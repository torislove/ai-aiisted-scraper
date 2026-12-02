import React, { useState } from 'react';
import { Search, LayoutDashboard, FolderArchive, Wifi, WifiOff, Menu, X } from 'lucide-react';
import { Logo, StatusPill } from '../ui';
import { formatNumber } from '../uiFormatters';
import AccountMenu from './AccountMenu';
import LiquidButton from '@shared/ui/LiquidButton';
import EditionSwitchPill from '@shared/ui/EditionSwitchPill';
import EditionCompareModal from '@shared/ui/EditionCompareModal';
import UiThemeToggle from '@shared/ui/UiThemeToggle';
import { shouldSkipEditionModal, buildEditionSwitchUrl } from '@shared/utils/editionCompareHelpers';
import useIsMobileViewport from '@shared/hooks/useIsMobileViewport';
import { navigateUnifiedUrl } from '../utils/editionSwitch';
import { useUiTheme } from '@shared/ui/uiTheme';

export default function CommandCenterHeader({
  navigate,
  activeTab,
  setActiveTab,
  effectiveRuns = [],
  isEngineReady = false,
  sseStatus = 'connecting',
  isMaster = false,
  searchCountry = 'IN',
  isHeroMode = false,
  onResetToHero,
  onOpenFolders,
  foldersCount = 0
}) {
  const { isAurora } = useUiTheme();
  const isMobile = useIsMobileViewport(767);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [switchTarget, setSwitchTarget] = useState(null);

  const handleRequestSwitch = (target) => {
    const current = isMaster ? 'master' : 'client';
    if (shouldSkipEditionModal()) {
      if (target === current) {
        window.dispatchEvent(new Event('scraper:focus-search'));
      } else {
        void navigateUnifiedUrl(buildEditionSwitchUrl(target, { country: searchCountry }));
      }
      return;
    }
    setSwitchTarget(target);
  };

  const isCockpitActive = !isHeroMode && (activeTab === 'cockpit' || activeTab === 'leads');
  const isFoldersActive = activeTab === 'runs' || activeTab === 'sessions';
  const countBadge = formatNumber(foldersCount || effectiveRuns?.length || 0);
  const goLandingSearch = () => {
    setMobileMenuOpen(false);
    if (navigate) navigate('/');
    else onResetToHero?.();
  };

  return (
    <>
      {isMobile ? (
        <header className={`v2-cmd-top ${isAurora ? 'lp-cockpit-header-pearl' : 'lp-cockpit-header-aurora'}`}>
          <div style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <button
              type="button"
              className="v2-cmd-home"
              onClick={goLandingSearch}
              title="Back to Landing Page Search & Folders"
            >
              <Logo compact theme={isAurora ? 'light' : 'dark'} />
            </button>

            <div className="v2-cmd-top-status">
              <StatusPill tone={isEngineReady ? 'lime' : sseStatus === 'connecting' ? 'amber' : 'red'} pulse={isEngineReady}>
                {isEngineReady ? <Wifi size={11} /> : <WifiOff size={11} />}
              </StatusPill>
              <AccountMenu variant={isMaster ? 'master' : 'client'} />
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Toggle workspace menu"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 8,
                  border: isAurora ? '1px solid rgba(15,23,42,0.14)' : '1px solid rgba(255,255,255,0.16)',
                  background: isAurora ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.08)',
                  color: isAurora ? '#0f172a' : '#f8fafc',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                {mobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
              </button>
            </div>
          </div>

          <div
            className="no-scrollbar"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              overflowX: 'auto',
              paddingTop: 6,
              borderTop: isAurora ? '1px solid rgba(15,23,42,0.08)' : '1px solid rgba(255,255,255,0.1)'
            }}
          >
            <button
              type="button"
              onClick={goLandingSearch}
              style={{
                minHeight: 36,
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                borderRadius: 8,
                border: isAurora ? '1px solid rgba(15,23,42,0.16)' : '1px solid rgba(255,255,255,0.72)',
                background: isAurora ? '#0f172a' : 'linear-gradient(180deg, #ffffff 0%, #f1f5f9 92%)',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 650,
                color: isAurora ? '#ffffff' : '#0b1220',
                cursor: 'pointer'
              }}
            >
              <Search size={12} /> New Search
            </button>
            <button
              type="button"
              onClick={() => setActiveTab?.('leads')}
              style={{
                minHeight: 36,
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                borderRadius: 8,
                border: `1px solid ${isCockpitActive ? (isAurora ? 'rgba(15,157,143,0.34)' : 'rgba(255,255,255,0.18)') : 'transparent'}`,
                background: isCockpitActive ? (isAurora ? 'rgba(15,157,143,0.12)' : 'rgba(255,255,255,0.1)') : 'transparent',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 600,
                color: isAurora ? '#0f172a' : '#f8fafc',
                cursor: 'pointer'
              }}
            >
              <LayoutDashboard size={12} /> Cockpit
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof onOpenFolders === 'function') onOpenFolders();
                else setActiveTab?.('sessions');
              }}
              style={{
                minHeight: 36,
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                borderRadius: 10,
                border: `1px solid ${isFoldersActive ? (isAurora ? 'rgba(15,157,143,0.34)' : 'rgba(255,255,255,0.18)') : 'transparent'}`,
                background: isFoldersActive ? (isAurora ? 'rgba(15,157,143,0.12)' : 'rgba(255,255,255,0.1)') : 'transparent',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 600,
                color: isAurora ? '#0f172a' : '#f8fafc',
                cursor: 'pointer'
              }}
            >
              <FolderArchive size={12} /> Folders ({countBadge})
            </button>
          </div>

          {mobileMenuOpen && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', paddingTop: 6, borderTop: isAurora ? '1px solid rgba(15,23,42,0.08)' : '1px solid rgba(255,255,255,0.1)' }}>
              <EditionSwitchPill theme={isAurora ? 'light' : 'dark'} isMaster={isMaster} onRequestSwitch={handleRequestSwitch} />
              <UiThemeToggle docked compact surface={isAurora ? 'light' : 'dark'} />
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  window.dispatchEvent(new CustomEvent('open-command-palette'));
                }}
                style={{
                  minHeight: 34,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: isAurora ? '1px solid rgba(15,23,42,0.14)' : '1px solid rgba(255,255,255,0.16)',
                  background: isAurora ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.08)',
                  color: isAurora ? '#0f172a' : '#e2e8f0',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: 'pointer'
                }}
              >
                <Search size={12} /> Quick Jump
              </button>
            </div>
          )}
        </header>
      ) : (
        <header className={`v2-cmd-top ${isAurora ? 'lp-cockpit-header-pearl' : 'lp-cockpit-header-aurora'}`}>
          {/* Same 1328px content rail as .lp-cockpit-main, so the centre nav,
              brand and status line up seamlessly with the Aurora top deck. */}
          <div
            style={{
              width: '100%',
              maxWidth: 1328,
              margin: '0 auto',
              display: 'grid',
              gridTemplateColumns: 'minmax(min-content, 1fr) auto minmax(min-content, auto)',
              alignItems: 'center',
              gap: 16
            }}
          >
          <div className="v2-cmd-brand">
            <button
              type="button"
              className="v2-cmd-home"
              onClick={goLandingSearch}
              title="Back to Landing Page Search & Folders"
            >
              <Logo compact theme={isAurora ? 'light' : 'dark'} />
            </button>
          </div>

          <nav
            aria-label="Workspace Navigation"
            className="no-scrollbar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              height: 44,
              padding: 3,
              borderRadius: 12,
              border: isAurora ? '1px solid rgba(15, 23, 42, 0.1)' : '1px solid rgba(255, 255, 255, 0.12)',
              background: isAurora ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.06)',
              overflowX: 'auto',
              minWidth: 0,
              justifySelf: 'center'
            }}
          >
            <LiquidButton
              size="sm"
              variant="ghost"
              icon={LayoutDashboard}
              onClick={() => setActiveTab?.('leads')}
              className={`is-nav-link${isCockpitActive ? ' is-active' : ''}`}
              style={{ height: 36, padding: '0 14px', fontSize: 12, borderRadius: 9, flexShrink: 0 }}
            >
              Cockpit
            </LiquidButton>
            <LiquidButton
              size="sm"
              variant="ghost"
              icon={FolderArchive}
              badge={countBadge}
              onClick={() => {
                if (typeof onOpenFolders === 'function') onOpenFolders();
                else setActiveTab?.('sessions');
              }}
              className={`is-nav-link${isFoldersActive ? ' is-active' : ''}`}
              style={{ height: 36, padding: '0 14px', fontSize: 12, borderRadius: 9, flexShrink: 0 }}
            >
              Folders
            </LiquidButton>
          </nav>

          <div className="v2-cmd-top-status">
            <StatusPill tone={isEngineReady ? 'lime' : sseStatus === 'connecting' ? 'amber' : 'red'} pulse={isEngineReady}>
              {isEngineReady ? <Wifi size={11} /> : <WifiOff size={11} />}
              {isEngineReady ? 'LIVE' : sseStatus === 'connecting' ? 'CONNECTING' : 'RECONNECTING'}
            </StatusPill>
            <UiThemeToggle docked compact surface={isAurora ? 'light' : 'dark'} />
            <EditionSwitchPill theme={isAurora ? 'light' : 'dark'} isMaster={isMaster} onRequestSwitch={handleRequestSwitch} />
            <AccountMenu variant={isMaster ? 'master' : 'client'} />
          </div>
          </div>
        </header>
      )}
      <EditionCompareModal
        isOpen={Boolean(switchTarget)}
        currentEdition={isMaster ? 'master' : 'client'}
        targetEdition={switchTarget || (isMaster ? 'client' : 'master')}
        context={{ country: searchCountry }}
        onClose={() => setSwitchTarget(null)}
      />
    </>
  );
}
