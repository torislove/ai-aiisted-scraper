import React from 'react';
import { Link } from 'react-router-dom';
import {
  Search, Layers, PhoneCall, FileSpreadsheet, Laptop, Server, ShieldCheck,
  Code2, Globe, Lock, ArrowRight, CheckCircle2, Sparkles
} from 'lucide-react';
import { CrmBrandLogo, ScraperHubLogo, CRM_VISUAL_META } from '../ui/CrmLogos';
import './whiteStory.css';

const COUNTRY_ADMIN_EXAMPLES = {
  IN: { label1: 'State / UT (Maharashtra)', label2: 'District (Guntur District)', cityEx: 'Chilakaluripet / Vijayawada / PIN 522616' },
  US: { label1: 'State (Texas)', label2: 'County / Parish (Harris County)', cityEx: 'Austin / Dallas / ZIP 78701' },
  GB: { label1: 'Nation / Region (Scotland)', label2: 'County / Metro Borough (Greater Manchester)', cityEx: 'London / Manchester / Leeds' },
  AU: { label1: 'State / Territory (NSW)', label2: 'Region / LGA (Greater Sydney)', cityEx: 'Sydney / Parramatta / Brisbane' },
  AE: { label1: 'Emirate (Dubai)', label2: 'Region / Emirate (Abu Dhabi Region)', cityEx: 'Deira / Business Bay / Marina' }
};

const PIPELINE_STEPS = [
  {
    step: '01 · Intent & Taxonomy',
    icon: Search,
    color: '#d97706',
    bg: '#fffbeb',
    title: 'Smart Query Expansion',
    desc: 'Understands local trade names, typos, and sovereign hierarchies across 5 active markets.'
  },
  {
    step: '02 · 6 Parallel Engines',
    icon: Layers,
    color: '#0284c7',
    bg: '#f0f9ff',
    title: 'Zero-Miss Sweep',
    desc: 'Queries Maps RPC, Local Directories, OSM POI, and Deep Web SERP side by side.'
  },
  {
    step: '03 · Contact Graph',
    icon: PhoneCall,
    color: '#059669',
    bg: '#ecfdf5',
    title: 'Mobile, WhatsApp & Email',
    desc: 'Deduplicates businesses and verifies direct mobiles, WhatsApp links, websites & socials.'
  },
  {
    step: '04 · Instant Delivery',
    icon: FileSpreadsheet,
    color: '#0b1220',
    bg: '#f8fafc',
    title: 'Sheets, Portal, API & CRM',
    desc: 'Open live in Google Sheets, share via contacts.scraper.co.in, push CRMs or stream JSON.'
  }
];

const CRM_IDS = Object.keys(CRM_VISUAL_META);

export default function WhiteVisualStories({ country = 'IN', onOpenClient, onOpenMaster }) {
  const cc = String(country || 'IN').toUpperCase();
  const adminEx = COUNTRY_ADMIN_EXAMPLES[cc] || COUNTRY_ADMIN_EXAMPLES.IN;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28, marginTop: 12 }}>
      {/* Story 1: 6-Engine Parallel Extraction Flow */}
      <section className="wp-story-section" id="architecture">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <span className="lv-eyebrow"><Sparkles size={12} /> Visual Pipeline</span>
            <h2 className="lv-title" style={{ marginBottom: 4 }}>From one search to verified buyer contacts in seconds.</h2>
            <p className="lv-sub" style={{ margin: 0 }}>
              Watch how Scraper.co.in sweeps micro-zones, enriches contacts, and feeds every downstream channel.
            </p>
          </div>
          <span style={{ fontSize: 11.5, fontWeight: 750, padding: '5px 10px', borderRadius: 999, background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' }}>
            Pay Per Scrape · Unlimited Leads Inside
          </span>
        </div>

        <div className="wp-flow-track">
          {PIPELINE_STEPS.map((st) => {
            const Icon = st.icon;
            return (
              <article key={st.step} className="wp-flow-step">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 10.5, fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>{st.step}</span>
                  <span style={{ width: 30, height: 30, borderRadius: 9, background: st.bg, color: st.color, display: 'grid', placeItems: 'center', border: `1px solid ${st.color}25` }}>
                    <Icon size={15} />
                  </span>
                </div>
                <h3 style={{ margin: '2px 0 0', fontSize: 14, fontWeight: 800, color: '#0b1220' }}>{st.title}</h3>
                <p style={{ margin: 0, fontSize: 12, color: '#475569', lineHeight: 1.45 }}>{st.desc}</p>
              </article>
            );
          })}
        </div>
      </section>

      {/* Story 2: Client Micro-Zone vs Master Strict District & State */}
      <section className="wp-story-section">
        <span className="lv-eyebrow"><Globe size={12} /> Territory Precision</span>
        <h2 className="lv-title" style={{ marginBottom: 4 }}>Clear boundary: Cities in Client, Districts &amp; States in Master.</h2>
        <p className="lv-sub" style={{ margin: 0 }}>
          Both workspaces share your account, folders &amp; credits — pick the exact territory granularity your campaign needs.
        </p>

        <div className="wp-diff-grid">
          <div className="wp-diff-card wp-diff-card--client">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 850, fontSize: 15, color: '#0b1220' }}>
                <Laptop size={17} color="#d97706" /> Client Edition (City Cockpit)
              </span>
              <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }}>
                City · Town · PIN
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>
              Explodes any single city or town into <strong>15–30 micro-zones, wards &amp; neighbourhoods</strong> so zero local storefronts are missed.
            </div>
            <div style={{ padding: '10px 12px', borderRadius: 10, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 12, color: '#475569' }}>
              <strong style={{ color: '#0b1220' }}>Allowed Targets ({cc}):</strong> {adminEx.cityEx}
            </div>
            {onOpenClient && (
              <button type="button" onClick={onOpenClient} style={{ width: 'fit-content', padding: '7px 13px', borderRadius: 9, border: 'none', background: '#d97706', color: '#ffffff', fontSize: 12, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                Open Client Cockpit <ArrowRight size={13} />
              </button>
            )}
          </div>

          <div className="wp-diff-card wp-diff-card--master">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 850, fontSize: 15, color: '#0b1220' }}>
                <Server size={17} color="#0284c7" /> Master Edition (Territory Fleet)
              </span>
              <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#f0f9ff', color: '#0369a1', border: '1px solid #bae6fd' }}>
                District · County · State ONLY
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>
              Runs strictly on <strong>Districts, Counties, LGAs, Emirates &amp; States</strong> — automatically cascading across every town &amp; mandal inside. Standalone cities are converted to their parent territory automatically.
            </div>
            <div style={{ padding: '10px 12px', borderRadius: 10, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 12, color: '#475569' }}>
              <strong style={{ color: '#0b1220' }}>Required Targets ({cc}):</strong> {adminEx.label2} · {adminEx.label1}
            </div>
            {onOpenMaster && (
              <button type="button" onClick={onOpenMaster} style={{ width: 'fit-content', padding: '7px 13px', borderRadius: 9, border: 'none', background: '#0b1220', color: '#ffffff', fontSize: 12, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                Open Master Fleet <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Story 3: All 9 CRM Connectors Visual Wall */}
      <section className="wp-story-section" id="crms">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <span className="lv-eyebrow"><CheckCircle2 size={12} /> 30-Second CRM Sync</span>
            <h2 className="lv-title" style={{ marginBottom: 4 }}>Connect Scraper.co.in to every major CRM &amp; automation tool.</h2>
            <p className="lv-sub" style={{ margin: 0 }}>
              Built-in field mapping, HMAC-SHA256 signing &amp; step-by-step guides — sync saved folders or auto-push on completion.
            </p>
          </div>
          <Link to="/crm" style={{ height: 36, padding: '0 14px', borderRadius: 9, background: '#0b1220', color: '#ffffff', fontSize: 12, fontWeight: 800, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ScraperHubLogo size={18} /> Setup Any CRM in 30s <ArrowRight size={13} />
          </Link>
        </div>

        <div className="wp-crm-wall">
          {CRM_IDS.map((id) => {
            const meta = CRM_VISUAL_META[id];
            return (
              <Link key={id} to="/crm" className="wp-crm-tile">
                <CrmBrandLogo id={id} size={34} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0b1220', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{meta.name}</div>
                  <div style={{ fontSize: 10.5, color: '#64748b' }}>{meta.setupTime} · {meta.authBadge}</div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Story 4: Secured Contacts Portal + Developer API Showcase */}
      <section className="wp-story-section">
        <div className="wp-share-preview">
          <div style={{ padding: 18, borderRadius: 14, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: '#047857', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <ShieldCheck size={14} /> contacts.scraper.co.in · Secure Sharing
              </span>
              <span style={{ fontSize: 10.5, fontWeight: 750, padding: '2px 8px', borderRadius: 999, background: '#ffffff', border: '1px solid #cbd5e1', color: '#0b1220', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Lock size={10} color="#d97706" /> PIN + Signed CSV Tokens
              </span>
            </div>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 850, color: '#0b1220' }}>
              Publish instant lead webpages &amp; Google Sheets with security lockouts.
            </h3>
            <p style={{ margin: 0, fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>
              Share clean mobile-ready contact pages on <strong>contacts.scraper.co.in</strong> or your custom domain — protected with hashed PIN locks (5-attempt lockout), link expiry, CSV formula safety, and 1-click <em>Open in Google Sheets</em>.
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 'auto' }}>
              <Link to="/contacts" style={{ padding: '7px 12px', borderRadius: 8, background: '#047857', color: '#ffffff', fontSize: 12, fontWeight: 800, textDecoration: 'none' }}>Browse Contacts Portal</Link>
              <Link to="/share" style={{ padding: '7px 12px', borderRadius: 8, background: '#ffffff', border: '1px solid #cbd5e1', color: '#0b1220', fontSize: 12, fontWeight: 750, textDecoration: 'none' }}>Custom Domain Share Hub</Link>
            </div>
          </div>

          <div style={{ padding: 18, borderRadius: 14, background: '#ffffff', border: '1.5px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: '#0369a1', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Code2 size={14} /> Developer API v1 (api.scraper.co.in)
              </span>
              <span style={{ fontSize: 10.5, fontWeight: 750, padding: '2px 8px', borderRadius: 999, background: '#fffbeb', border: '1px solid #fde68a', color: '#b45309' }}>
                2 Free Sandbox Scrapes
              </span>
            </div>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 850, color: '#0b1220' }}>
              Embed Client City &amp; Master District scraping into your app.
            </h3>
            <pre style={{ margin: 0, padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 10.5, color: '#0b1220', overflowX: 'auto' }}>{`POST /api/v1/master/search
x-api-key: sk_live_...
{"query":"paint stores","location":"Guntur District","country":"IN"}`}</pre>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 'auto' }}>
              <Link to="/api-docs" style={{ padding: '7px 12px', borderRadius: 8, background: '#0b1220', color: '#ffffff', fontSize: 12, fontWeight: 800, textDecoration: 'none' }}>Open API Playground</Link>
              <Link to="/pricing?tab=api" style={{ padding: '7px 12px', borderRadius: 8, background: '#ffffff', border: '1px solid #cbd5e1', color: '#0b1220', fontSize: 12, fontWeight: 750, textDecoration: 'none' }}>API Pricing &amp; Packs</Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
