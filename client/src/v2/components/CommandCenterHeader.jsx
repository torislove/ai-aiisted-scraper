import React, { useState } from 'react';
import { Search, LayoutDashboard, FolderArchive, Wifi, WifiOff, Layers, Menu, X } from 'lucide-react';
import { Logo, StatusPill } from '../ui';
import { formatNumber } from '../uiFormatters';
import AccountMenu from './AccountMenu';
import LiquidButton from '@shared/ui/LiquidButton';
import CategoryAtlasDrawer from '@shared/cockpit/CategoryAtlasDrawer';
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
  const [atlasOpen, setAtlasOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [switchTarget, setSwitchTarget] = useState(null);

  const handleRequestSwitch = (target) => {
    const current = isMaster ? 'master' : 'client';
    if (target !== current && shouldSkipEditionModal()) {
      void navigateUnifiedUrl(buildEditionSwitchUrl(target, { country: searchCountry }));
      return;
    }
    setSwitchTarget(target);
  };

  const isCockpitActive = !isHeroMode && (activeTab === 'cockpit' || activeTab === 'leads');
  const isFoldersActive = activeTab === 'runs' || activeTab === 'sessions';
  const countBadge = formatNumber(foldersCount || effectiveRuns?.length || 0);

  return (
    <>
      {isMobile ? (
        <header className="v2-cmd-top">
          <div style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <button
              type="button"
              className="v2-cmd-home"
              onClick={() => {
                if (navigate) navigate('/');
                else if (onResetToHero) onResetToHero();
              }}
              title="Back to Landing Page Search & Folders"
            >
              <Logo compact theme={isMaster ? 'dark' : 'light'} />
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
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  border: '1px solid rgba(217,119,6,0.34)',
                  background: '#fffbeb',
                  color: '#92400e',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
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
              borderTop: '1px solid rgba(15,23,42,0.08)'
            }}
          >
            <button
              type="button"
              onClick={() => {
                if (navigate) navigate('/');
                else onResetToHero?.();
              }}
              style={{
                minHeight: 36,
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                borderRadius: 10,
                border: '1px solid #e2e8f0',
                background: '#ffffff',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 700,
                color: '#334155',
                cursor: 'pointer'
              }}
            >
              <Search size={12} /> Search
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
                borderRadius: 10,
                border: `1px solid ${isCockpitActive ? '#d97706' : '#e2e8f0'}`,
                background: isCockpitActive ? '#fffbeb' : '#ffffff',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 700,
                color: isCockpitActive ? '#92400e' : '#334155',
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
                border: `1px solid ${isFoldersActive ? '#d97706' : '#e2e8f0'}`,
                background: isFoldersActive ? '#fffbeb' : '#ffffff',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 700,
                color: isFoldersActive ? '#92400e' : '#334155',
                cursor: 'pointer'
              }}
            >
              <FolderArchive size={12} /> Folders ({countBadge})
            </button>
            <button
              type="button"
              onClick={() => setAtlasOpen(true)}
              style={{
                minHeight: 36,
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                borderRadius: 10,
                border: 'none',
                background: '#0284c7',
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 700,
                color: '#ffffff',
                cursor: 'pointer'
              }}
            >
              <Layers size={12} /> Atlas
            </button>
          </div>

          {mobileMenuOpen && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid rgba(15,23,42,0.08)' }}>
              <EditionSwitchPill isMaster={isMaster} onRequestSwitch={handleRequestSwitch} />
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  window.dispatchEvent(new CustomEvent('open-command-palette'));
                }}
                style={{
                  minHeight: 34,
                  padding: '0 10px',
                  borderRadius: 10,
                  border: '1px solid rgba(217,119,6,0.34)',
                  background: '#fffbeb',
                  color: '#92400e',
                  fontSize: 11.5,
                  fontWeight: 700,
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
        <header
          className="v2-cmd-top"
          style={{
            display: 'grid',
            gridTemplateColumns: 'auto minmax(0, 1fr) auto',
            alignItems: 'center',
            gap: 12
          }}
        >
          <div className="v2-cmd-brand">
            <button
              type="button"
              className="v2-cmd-home"
              onClick={() => {
                if (navigate) navigate('/');
                else if (onResetToHero) onResetToHero();
              }}
              title="Back to Landing Page Search & Folders"
            >
              <Logo compact theme={isMaster ? 'dark' : 'light'} />
            </button>
            <EditionSwitchPill isMaster={isMaster} onRequestSwitch={handleRequestSwitch} />
          </div>

          <nav
            aria-label="Workspace Navigation"
            className="no-scrollbar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              overflowX: 'auto',
              padding: '2px 6px 5px',
              minWidth: 0
            }}
          >
            <LiquidButton
              size="sm"
              variant={isHeroMode ? 'gold' : 'glass-gold'}
              icon={Search}
              onClick={() => {
                if (navigate) navigate('/');
                else onResetToHero?.();
              }}
              style={{ height: 32, padding: '0 13px', fontSize: 11.5, borderRadius: 10, flexShrink: 0 }}
            >
              Search
            </LiquidButton>
            <LiquidButton
              size="sm"
              variant={isCockpitActive ? 'gold' : 'glass-gold'}
              icon={LayoutDashboard}
              onClick={() => setActiveTab?.('leads')}
              style={{ height: 32, padding: '0 13px', fontSize: 11.5, borderRadius: 10, flexShrink: 0 }}
            >
              Cockpit
            </LiquidButton>
            <LiquidButton
              size="sm"
              variant={isFoldersActive ? 'gold' : 'glass-gold'}
              icon={FolderArchive}
              badge={countBadge}
              onClick={() => {
                if (typeof onOpenFolders === 'function') onOpenFolders();
                else setActiveTab?.('sessions');
              }}
              style={{ height: 32, padding: '0 13px', fontSize: 11.5, borderRadius: 10, flexShrink: 0 }}
            >
              Folders
            </LiquidButton>
            <LiquidButton
              size="sm"
              variant={atlasOpen ? 'gold' : 'sapphire'}
              icon={Layers}
              onClick={() => setAtlasOpen(true)}
              title="Browse Services vs. Product Stores & Malls animated tree across all 5 markets"
              style={{ height: 32, padding: '0 13px', fontSize: 11.5, borderRadius: 10, flexShrink: 0 }}
            >
              Services vs Stores
            </LiquidButton>
          </nav>

          <div className="v2-cmd-top-status">
            <StatusPill tone={isEngineReady ? 'lime' : sseStatus === 'connecting' ? 'amber' : 'red'} pulse={isEngineReady}>
              {isEngineReady ? <Wifi size={11} /> : <WifiOff size={11} />}
              {isEngineReady ? 'LIVE' : sseStatus === 'connecting' ? 'CONNECTING' : 'RECONNECTING'}
            </StatusPill>
            <AccountMenu variant={isMaster ? 'master' : 'client'} />
          </div>
        </header>
      )}
      <CategoryAtlasDrawer isOpen={atlasOpen} onClose={() => setAtlasOpen(false)} country={searchCountry} />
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
