import React, { useState } from 'react';
import { Search, LayoutDashboard, FolderArchive, Wifi, WifiOff, Menu, X, ArrowLeft, Home, Share2, Webhook, Code2 } from 'lucide-react';
import { Logo, StatusPill } from '../ui';
import { formatNumber } from '../uiFormatters';
import AccountMenu from './AccountMenu';
import LiquidButton from '@shared/ui/LiquidButton';
import EditionSwitchPill from '@shared/ui/EditionSwitchPill';
import EditionCompareModal from '@shared/ui/EditionCompareModal';
import { shouldSkipEditionModal, buildEditionSwitchUrl } from '@shared/utils/editionCompareHelpers';
import useIsMobileViewport from '@shared/hooks/useIsMobileViewport';
import { navigateUnifiedUrl } from '../utils/editionSwitch';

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
  const goBack = () => {
    setMobileMenuOpen(false);
    if (window.history.length > 1 && navigate) navigate(-1);
    else goLandingSearch();
  };

  return (
    <>
      {isMobile ? (
        <header className="v2-cmd-top lp-cockpit-header-classic">
          <div style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <button
              type="button"
              className="v2-cmd-home"
              onClick={goLandingSearch}
              title="Back to Landing Page Search & Folders"
            >
              <Logo compact theme="light" />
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
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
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
              borderTop: '1px solid #e2e8f0'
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
                border: '1px solid #0f172a',
                background: '#0f172a',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 650,
                color: '#ffffff',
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
                border: `1px solid ${isCockpitActive ? '#f59e0b' : 'transparent'}`,
                background: isCockpitActive ? '#fffbeb' : 'transparent',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 600,
                color: '#0f172a',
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
                border: `1px solid ${isFoldersActive ? '#f59e0b' : 'transparent'}`,
                background: isFoldersActive ? '#fffbeb' : 'transparent',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 600,
                color: '#0f172a',
                cursor: 'pointer'
              }}
            >
              <FolderArchive size={12} /> Folders ({countBadge})
            </button>
          </div>

          {mobileMenuOpen && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid #e2e8f0' }}>
              <EditionSwitchPill theme="light" isMaster={isMaster} onRequestSwitch={handleRequestSwitch} />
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
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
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
        <header className="v2-cmd-top lp-cockpit-header-classic">
          <div
            style={{
              width: '100%',
              maxWidth: '100%',
              margin: '0 auto',
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
              alignItems: 'center',
              gap: 10
            }}
          >
          <div className="v2-cmd-brand" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', justifySelf: 'start', minWidth: 0 }}>
            <button
              type="button"
              onClick={goBack}
              title="Back to previous page"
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
              <ArrowLeft size={13} />
              <span>Back</span>
            </button>
            <button
              type="button"
              onClick={goLandingSearch}
              title="Go to Home Launchpad"
              aria-label="Go Home"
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
              <Home size={13} />
              <span>Home</span>
            </button>
            <button
              type="button"
              className="v2-cmd-home"
              onClick={goLandingSearch}
              title="Back to Home"
            >
              <Logo compact theme="light" />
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
              border: '1px solid #e2e8f0',
              background: '#f8fafc',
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
                else navigate?.('/folders');
              }}
              className={`is-nav-link${isFoldersActive ? ' is-active' : ''}`}
              style={{ height: 36, padding: '0 12px', fontSize: 12, borderRadius: 9, flexShrink: 0 }}
            >
              Folders
            </LiquidButton>
            <LiquidButton
              size="sm"
              variant="ghost"
              icon={Share2}
              onClick={() => navigate?.('/share')}
              className="is-nav-link"
              style={{ height: 36, padding: '0 11px', fontSize: 12, borderRadius: 9, flexShrink: 0 }}
            >
              Share
            </LiquidButton>
            <LiquidButton
              size="sm"
              variant="ghost"
              icon={Webhook}
              onClick={() => navigate?.('/crm')}
              className="is-nav-link"
              style={{ height: 36, padding: '0 11px', fontSize: 12, borderRadius: 9, flexShrink: 0 }}
            >
              CRM
            </LiquidButton>
            <LiquidButton
              size="sm"
              variant="ghost"
              icon={Code2}
              onClick={() => navigate?.('/api-docs')}
              className="is-nav-link"
              style={{ height: 36, padding: '0 11px', fontSize: 12, borderRadius: 9, flexShrink: 0 }}
            >
              API
            </LiquidButton>
          </nav>

          <div className="v2-cmd-top-status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'nowrap', gap: 6, justifySelf: 'end', minWidth: 0, whiteSpace: 'nowrap' }}>
            <button
              type="button"
              className="lp-cmd-kbd"
              onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
              title="Open Quick Navigation & Keyboard Shortcuts (Ctrl+K)"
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
              <kbd style={{ fontSize: 10, fontFamily: 'monospace' }}>⌘K</kbd>
            </button>
            <StatusPill tone={isEngineReady ? 'lime' : sseStatus === 'connecting' ? 'amber' : 'red'} pulse={isEngineReady}>
              {isEngineReady ? <Wifi size={11} /> : <WifiOff size={11} />}
              {isEngineReady ? 'LIVE' : sseStatus === 'connecting' ? 'CONNECTING' : 'RECONNECTING'}
            </StatusPill>
            <EditionSwitchPill theme="light" isMaster={isMaster} onRequestSwitch={handleRequestSwitch} />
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
