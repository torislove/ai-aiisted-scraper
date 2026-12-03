import React from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import {
  Crosshair,
  FolderOpen,
  Share2,
  Plug,
  Code2,
  CreditCard,
  Puzzle,
  Sparkles,
  Info
} from 'lucide-react';
import OmniSearchBar from '../search/OmniSearchBar';
import HeroBrandLockup from '../ui/HeroBrandLockup';
import AuroraMarketRail from './AuroraMarketRail';
import QueryBubbles3D from './QueryBubbles3D';
import './auroraLanding.css';

const LAUNCHPAD_TILES = [
  { to: '/command', label: 'Lead Cockpit', desc: 'Watch zones scrape live & export contacts', icon: Crosshair, accent: '#b45309', bg: '#fffbeb' },
  { to: '/folders', label: 'Saved Folders', desc: 'Open past scrapes & download CSV', icon: FolderOpen, accent: '#047857', bg: '#ecfdf5' },
  { to: '/share', label: 'Share Contacts', desc: 'Share CSV links using your own domain', icon: Share2, accent: '#b45309', bg: '#fffbeb' },
  { to: '/crm', label: 'CRM & Webhooks', desc: 'Sync leads to HubSpot, Zoho, Sheets & n8n', icon: Plug, accent: '#0f766e', bg: '#f0fdfa' },
  { to: '/api-docs', label: 'Developer API', desc: 'Generate Client/Master keys & test API', icon: Code2, accent: '#1d4ed8', bg: '#eff6ff' },
  { to: '/pricing', label: 'Pricing & Plans', desc: 'Pay per scrape — unlimited contacts inside', icon: CreditCard, accent: '#334155', bg: '#f8fafc' },
  { to: '/extensions', label: 'Browser Extension', desc: 'Connect Chrome, Edge, or Firefox lanes', icon: Puzzle, accent: '#0369a1', bg: '#f0f9ff' },
  { to: '/why-us', label: 'Why LocIntel', desc: 'Speed, coverage & cost comparison', icon: Sparkles, accent: '#334155', bg: '#f8fafc' }
];

export default function AuroraLandingHero({
  edition = 'client',
  country = 'IN',
  setCountry,
  query = '',
  setQuery,
  city = '',
  setCity,
  suggestFn,
  onSearch,
  onPickSuggestion,
  customSearchBar = null,
  onOpenOverview
}) {
  return (
    <section id="overview" className="aurora aurora--classic">
      <div className="aurora__bg" aria-hidden="true">
        <span className="aurora__grid" />
      </div>

      <motion.div
        className="aurora__content"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="aurora__brand" style={{ marginBottom: 2 }}>
          <HeroBrandLockup theme="light" />
        </div>

        <div className="aurora__eyebrow">
          <span className="aurora__pulse" />
          Live Local Business Contacts &amp; Leads
        </div>

        <h1 className="aurora__title">
          One search.
          <span>Every local contact.</span>
        </h1>

        <p className="aurora__sub">
          Find verified business phone numbers, emails, and addresses zone by zone — share CSVs on your domain or sync straight to any CRM.
        </p>

        <p className="aurora__mobile-caption">Live business contacts · 5 countries</p>
        <div className="aurora__mobile-label">Search across 5 countries</div>

        <div className="aurora__search">
          {customSearchBar || (
            <OmniSearchBar
              edition={edition}
              variant="hero"
              query={query}
              setQuery={setQuery}
              city={city}
              setCity={setCity}
              country={country}
              setCountry={setCountry}
              suggestFn={suggestFn}
              onStart={(subs, payload) => onSearch?.(subs, payload)}
              ctaLabel={edition === 'master' ? 'Sweep territory' : 'Find leads'}
            />
          )}
        </div>

        <QueryBubbles3D variant="rail" activeCountry={country} edition={edition} onPick={onPickSuggestion} />

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 14, fontSize: 11.5, color: '#475569', marginTop: 2 }}>
          <span><strong>1.</strong> {edition === 'master' ? 'Type trade & District / County / State' : 'Type trade & city'}</span>
          <span style={{ color: '#cbd5e1' }}>·</span>
          <span><strong>2.</strong> {edition === 'master' ? 'Watch multi-town district fleet extraction' : 'Watch zone-by-zone extraction'}</span>
          <span style={{ color: '#cbd5e1' }}>·</span>
          <span><strong>3.</strong> Share CSV link, use API keys, or sync CRM</span>
          <span style={{ color: '#cbd5e1' }}>·</span>
          <span>Press <kbd style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, border: '1px solid #cbd5e1', background: '#ffffff' }}>⌘K</kbd> anywhere</span>
        </div>

        <div className="aurora__proof">
          <AuroraMarketRail country={country} setCountry={setCountry} />
        </div>

        <div className="lp-launchpad-grid" aria-label="Workspace tools">
          {LAUNCHPAD_TILES.map((tile) => {
            const Icon = tile.icon;
            return (
              <Link
                key={tile.to}
                to={tile.to === '/command' ? `/command?country=${encodeURIComponent(country)}` : tile.to}
                className="lp-launchpad-card"
              >
                <span
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 9,
                    background: tile.bg,
                    color: tile.accent,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    border: '1px solid rgba(15,23,42,0.06)'
                  }}
                >
                  <Icon size={16} />
                </span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 800, color: '#0b1220', lineHeight: 1.25 }}>
                    {tile.label}
                  </span>
                  <span style={{ display: 'block', fontSize: 11.5, color: '#475569', lineHeight: 1.35, marginTop: 2 }}>
                    {tile.desc}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>

        {onOpenOverview && (
          <div style={{ marginTop: 6, display: 'flex', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={onOpenOverview}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 14px',
                borderRadius: 999,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#334155',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Info size={13} />
              How Coverage &amp; Editions Work
            </button>
          </div>
        )}
      </motion.div>
    </section>
  );
}
