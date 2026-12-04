import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2, XCircle, Cpu, Zap, ArrowRight, Server, DollarSign, Layers, Search, Gauge
} from 'lucide-react';
import { CompetitorBadge, COMPETITOR_LIST } from '../components/CompetitorBadges';
import SingleScreenShell from '../ui/SingleScreenShell';
import SeoHead from '../seo/SeoHead';

const SOLVED_PAINS = [
  {
    icon: Search,
    color: '#059669',
    title: 'Zero Config — Type Plain English',
    problem: 'Apify & PhantomBuster force complex JSON Actors, cookies, and CSS selectors.',
    solution: 'Type "paint store in Chilakaluripet". Our geo engine splits 29+ zones, entities, and subcategories automatically.'
  },
  {
    icon: Cpu,
    color: '#0284c7',
    title: '40x Lighter RAM (~80 MB vs 3.2 GB)',
    problem: 'Headless Chromium scrapers consume 2–4 GB RAM per worker and trigger heavy cloud fees.',
    solution: 'Zero-Chromium multi-engine runs in ~80 MB RAM with optional local extension lanes or Dedicated Server RAM.'
  },
  {
    icon: DollarSign,
    color: '#d97706',
    title: 'Pay Per Scrape — Never Per Lead',
    problem: 'Outscraper & Apollo charge per lead + extra for email enrichment across full city sweeps.',
    solution: '1 Scrape = 1 full city sweep with phones, emails, WhatsApp, custom-domain CSV sharing, and CRM push included.'
  },
  {
    icon: Server,
    color: '#0f172a',
    title: 'Made in India · True Zone & Village Depth',
    problem: 'Foreign tools cap Google Maps to top 20 results per city and miss Indian towns, mandals, and panchayats.',
    solution: 'Engineered in India for global scale: auto-splits every city & district into HQ Wards, Towns, Mandals & Villages across IN, US, UK, AU & UAE — with 100% free checkpoint resumes.'
  }
];

const RAM_BENCHMARKS = [
  { brand: 'scraper', label: 'Scraper.co.in / LocIntel (Zero-Chromium Engine)', mb: 82, maxMb: 3400, color: '#10b981', tag: '40x LIGHTER' },
  { brand: 'instantdata', label: 'Browser Tab Extensions (DOM)', mb: 950, maxMb: 3400, color: '#64748b', tag: 'SINGLE TAB' },
  { brand: 'phantombuster', label: 'PhantomBuster Cloud Browser', mb: 1850, maxMb: 3400, color: '#f97316', tag: 'CLOUD QUEUE' },
  { brand: 'apify', label: 'Apify Playwright / Puppeteer', mb: 2650, maxMb: 3400, color: '#14b8a6', tag: 'HIGH COMPUTE' },
  { brand: 'outscraper', label: 'Legacy Headless Chrome Farms', mb: 3400, maxMb: 3400, color: '#0ea5e9', tag: '40x HEAVIER' }
];

const COMPARISON_ROWS = [
  { brand: 'scraper', highlight: true, price: '$69 / $179 / $349 mo', per1k: 'Per Scrape · Client + Master', ram: '~80 MB (Zero Chromium)', freshness: 'Live Multi-Engine SSE', enrichment: 'Phone + Email + CSV Share + CRM', noExtOption: 'Yes (Dedicated RAM)' },
  { brand: 'apollo', price: '$99 – $447+/mo', per1k: 'Credit-gated seats', ram: 'Static DB (Stale)', freshness: 'Months-old DB', enrichment: 'Extra export credits', noExtOption: 'Web only (no live zones)' },
  { brand: 'outscraper', price: 'Metered + $299+ agency', per1k: '$20–$22 / 1k enriched', ram: 'Heavy cloud queue', freshness: 'Batch queue wait', enrichment: 'Paid add-on per field', noExtOption: 'Cloud queue only' },
  { brand: 'apify', price: '$49 – $999/mo', per1k: 'Compute + Proxy fees', ram: '2.6 GB+ Playwright', freshness: 'Actor-dependent', enrichment: 'Separate Actors', noExtOption: 'Cloud actors only' },
  { brand: 'phantombuster', price: '$69 – $439/mo', per1k: 'Time-slot limited', ram: '1.8 GB+ Cloud Chrome', freshness: 'Slot-throttled', enrichment: '3rd-party', noExtOption: 'Needs session cookies' },
  { brand: 'instantdata', price: 'Free / Manual', per1k: 'Manual clicking', ram: '950 MB+ Local Tab', freshness: 'Single page only', enrichment: 'None (raw DOM)', noExtOption: 'Extension-only' }
];

export default function WhyUsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('pains'); // 'pains' | 'ram' | 'compare'

  return (
    <SingleScreenShell
      title="Why Scraper.co.in (Made in India)"
      badge="Zero-Chromium ~80 MB RAM · 40x Lighter"
      subtitle="Full India & Global 5-Market zone scale vs Apollo, Outscraper, Apify & PhantomBuster"
      headerRight={(
        <button
          type="button"
          onClick={() => navigate('/command')}
          style={{ height: 32, padding: '0 12px', borderRadius: 8, border: 'none', background: '#059669', color: '#ffffff', fontSize: 12, fontWeight: 750, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
        >
          <Zap size={13} /> Launch Cockpit
        </button>
      )}
    >
      <SeoHead
        title="Why Scraper.co.in (Made in India) vs Apollo, Outscraper, Apify & PhantomBuster"
        description="Built in India for global B2B extraction scale: compare ~80 MB zero-Chromium speed, 100% free zone resumes, full ward/town/mandal/village coverage, Developer API v1, and per-scrape economics against Apollo.io, Outscraper, Apify & PhantomBuster."
        path="/why-us"
      />
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, flexShrink: 0 }}>
          <div style={{ display: 'inline-flex', gap: 4, padding: 4, borderRadius: 11, background: '#ffffff', border: '1px solid #e2e8f0' }}>
            {[
              { id: 'pains', label: 'Key Advantages', icon: Search },
              { id: 'ram', label: 'RAM Benchmark', icon: Gauge },
              { id: 'compare', label: 'Competitor Table', icon: Layers }
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  style={{ height: 30, padding: '0 12px', borderRadius: 8, border: 'none', background: active ? '#0b1220' : 'transparent', color: active ? '#ffffff' : '#475569', fontSize: 12, fontWeight: 750, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
                >
                  <Icon size={13} /> {item.label}
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <CompetitorBadge brand="scraper" size={24} compact />
            <span style={{ fontSize: 11, fontWeight: 800, color: '#b45309' }}>VS</span>
            {COMPETITOR_LIST.slice(0, 4).map((slug) => (
              <span key={slug} style={{ padding: '2px 7px', borderRadius: 8, background: '#ffffff', border: '1px solid #e2e8f0' }}>
                <CompetitorBadge brand={slug} size={20} compact />
              </span>
            ))}
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: 2 }}>
          {tab === 'pains' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 14 }}>
              {SOLVED_PAINS.map((item) => {
                const Icon = item.icon;
                return (
                  <article key={item.title} style={{ background: '#ffffff', borderRadius: 16, padding: 18, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <span style={{ width: 38, height: 38, borderRadius: 11, background: `${item.color}16`, color: item.color, display: 'grid', placeItems: 'center' }}>
                      <Icon size={18} />
                    </span>
                    <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: '#0b1220' }}>{item.title}</h2>
                    <div style={{ fontSize: 12, color: '#991b1b', background: '#fef2f2', padding: '8px 10px', borderRadius: 9, lineHeight: 1.45 }}>
                      <strong>Old way:</strong> {item.problem}
                    </div>
                    <div style={{ fontSize: 12.5, color: '#065f46', background: '#ecfdf5', padding: '9px 11px', borderRadius: 9, lineHeight: 1.5, marginTop: 'auto' }}>
                      <strong>LocIntel:</strong> {item.solution}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {tab === 'ram' && (
            <section style={{ background: '#ffffff', borderRadius: 16, border: '1px solid #e2e8f0', padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 850, color: '#0b1220' }}>RAM Consumption Per Active Extraction Worker</h2>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#047857' }}>Lower RAM = Massive Parallel Zone Sweeps</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {RAM_BENCHMARKS.map((row) => {
                  const pct = Math.max(4, Math.round((row.mb / row.maxMb) * 100));
                  return (
                    <div key={row.label} style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 240px) 1fr auto', gap: 12, alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <CompetitorBadge brand={row.brand} size={24} showLabel={false} />
                        <span style={{ fontSize: 12.5, fontWeight: row.brand === 'scraper' ? 800 : 600, color: '#0b1220' }}>{row.label}</span>
                      </div>
                      <div style={{ height: 13, borderRadius: 999, background: '#f1f5f9', overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: row.color }} />
                      </div>
                      <div style={{ textAlign: 'right', minWidth: 105 }}>
                        <strong style={{ fontSize: 13, color: row.brand === 'scraper' ? '#047857' : '#334155' }}>{row.mb.toLocaleString()} MB</strong>
                        <div style={{ fontSize: 10, fontWeight: 800, color: row.brand === 'scraper' ? '#059669' : '#64748b' }}>{row.tag}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {tab === 'compare' && (
            <section style={{ background: '#ffffff', borderRadius: 16, border: '1px solid #e2e8f0', padding: 16, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 780, fontSize: 12.5 }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569', fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 8px' }}>Platform</th>
                    <th style={{ padding: '10px 8px' }}>Monthly Price</th>
                    <th style={{ padding: '10px 8px' }}>Model</th>
                    <th style={{ padding: '10px 8px' }}>RAM Footprint</th>
                    <th style={{ padding: '10px 8px' }}>Freshness</th>
                    <th style={{ padding: '10px 8px' }}>Included Stack</th>
                    <th style={{ padding: '10px 8px' }}>Zero-Ext Option</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.brand} style={{ borderBottom: '1px solid #f1f5f9', background: row.highlight ? '#f0fdf4' : 'transparent', fontWeight: row.highlight ? 750 : 500 }}>
                      <td style={{ padding: '11px 8px' }}><CompetitorBadge brand={row.brand} size={26} compact /></td>
                      <td style={{ padding: '11px 8px', color: row.highlight ? '#047857' : '#334155' }}>{row.price}</td>
                      <td style={{ padding: '11px 8px', color: row.highlight ? '#047857' : '#475569' }}>{row.per1k}</td>
                      <td style={{ padding: '11px 8px', color: row.highlight ? '#047857' : '#475569' }}>{row.ram}</td>
                      <td style={{ padding: '11px 8px', color: row.highlight ? '#047857' : '#475569' }}>{row.freshness}</td>
                      <td style={{ padding: '11px 8px', color: row.highlight ? '#047857' : '#475569' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {row.highlight ? <CheckCircle2 size={13} color="#059669" /> : <XCircle size={13} color="#94a3b8" />}
                          {row.enrichment}
                        </span>
                      </td>
                      <td style={{ padding: '11px 8px', color: row.highlight ? '#b45309' : '#64748b' }}>{row.noExtOption}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, flexShrink: 0 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: '#0b1220' }}>
            Made in India · 5 Free Client + 1 Free Master Scrape · 100% Free Checkpointed Resumes · Paid Plans Coming Soon
          </span>
          <button
            type="button"
            onClick={() => navigate('/pricing')}
            style={{ height: 32, padding: '0 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0b1220', fontSize: 12, fontWeight: 750, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
          >
            Compare Pricing <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </SingleScreenShell>
  );
}
