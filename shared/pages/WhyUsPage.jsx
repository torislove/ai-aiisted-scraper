import React from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2, XCircle, Cpu, Zap, ShieldCheck, Sparkles,
  ArrowRight, Server, DollarSign, Layers, Search, Gauge
} from 'lucide-react';
import { CompetitorBadge, COMPETITOR_LIST } from '../components/CompetitorBadges';
import SeoHead from '../seo/SeoHead';

const SOLVED_PAINS = [
  {
    icon: Search,
    color: '#059669',
    title: 'Zero Config — Just Type Plain English',
    problem: 'Apify & PhantomBuster force you to configure Actors, JSON schemas, cookies, and CSS selectors.',
    solution: 'Type "hospitals in Hyderabad" or "roofers in Austin". Our AI intent & geo engine splits zones, entities, and subcategories automatically.'
  },
  {
    icon: Cpu,
    color: '#0284c7',
    title: '40x Lighter RAM (~80 MB vs 3.2 GB)',
    problem: 'Headless Chromium scrapers eat 2–4 GB RAM per worker, crash laptops, and charge huge cloud compute fees.',
    solution: 'Our Zero-Chromium polyglot engine runs in ~80 MB RAM with Go + Python TLS sidecars, plus optional User-RAM or Dedicated Server RAM.'
  },
  {
    icon: DollarSign,
    color: '#d97706',
    title: 'We Charge Per Scrape — NEVER Per Lead',
    problem: 'Outscraper & Apollo charge per lead + extra for emails. Scraping Doctors in New York (~22,400+) costs $420+, and Hyderabad (~11,800+) costs ₹18,000+.',
    solution: '1 Scrape = 1 full city sweep with ALL leads, phones, emails & WhatsApp included (~$5.80 / ₹240 per scrape), plus 1h/5h/1-Week passes with Client + Master together.'
  },
  {
    icon: Server,
    color: '#0f172a',
    title: 'Two Ways to Go Ultra-Fast',
    problem: 'Some users want free local acceleration; agencies want instant cloud speed on any device without extensions.',
    solution: 'Use our auto-detected Edge/Firefox/Chrome extension for free User-RAM lanes, OR choose Premium Server Access for zero-extension Dedicated Server RAM.'
  }
];

const RAM_BENCHMARKS = [
  { brand: 'scraper', label: 'Scraper.co.in (Zero-Chromium Engine)', mb: 82, maxMb: 3400, color: '#10b981', tag: '40x LIGHTER' },
  { brand: 'instantdata', label: 'Browser Tab Extensions (DOM)', mb: 950, maxMb: 3400, color: '#64748b', tag: 'SLOW / SINGLE TAB' },
  { brand: 'phantombuster', label: 'PhantomBuster Cloud Browser', mb: 1850, maxMb: 3400, color: '#f97316', tag: 'CLOUD QUEUE' },
  { brand: 'apify', label: 'Apify Headless Playwright / Puppeteer', mb: 2650, maxMb: 3400, color: '#14b8a6', tag: 'HIGH COMPUTE BILL' },
  { brand: 'outscraper', label: 'Legacy Headless Chrome Farms', mb: 3400, maxMb: 3400, color: '#0ea5e9', tag: '40x HEAVIER' }
];

const COMPARISON_ROWS = [
  {
    brand: 'scraper',
    highlight: true,
    price: '$69 / $179 / $349 mo',
    per1k: 'Per Scrape (~$2.99–$5.80) · 1h/5h/1w Passes',
    ram: '~80 MB (Zero Chromium)',
    freshness: 'Live Multi-Engine SSE',
    enrichment: 'Phone + Email + WhatsApp Included',
    ease: '1-Click Natural Search (Client + Master)',
    noExtOption: 'Yes (Premium Server RAM)'
  },
  {
    brand: 'apollo',
    price: '$99 – $447+/mo',
    per1k: 'Credit-gated seats',
    ram: 'Static DB (Stale)',
    freshness: 'Months-old static DB',
    enrichment: 'Extra export credits',
    ease: 'Complex filters',
    noExtOption: 'Web only (no live maps)'
  },
  {
    brand: 'outscraper',
    price: 'Metered + $299+ agency',
    per1k: '$20–$22 / 1k enriched',
    ram: 'Heavy cloud queue',
    freshness: 'Batch queue (wait)',
    enrichment: 'Paid add-on per field',
    ease: 'Form + task queue',
    noExtOption: 'Cloud queue only'
  },
  {
    brand: 'apify',
    price: '$49 – $999/mo',
    per1k: 'Compute + Proxy fees',
    ram: '2.6 GB+ Playwright',
    freshness: 'Actor-dependent',
    enrichment: 'Separate paid Actors',
    ease: 'Developer / JSON setup',
    noExtOption: 'Cloud actors only'
  },
  {
    brand: 'phantombuster',
    price: '$69 – $439/mo',
    per1k: 'Time-slot limited',
    ram: '1.8 GB+ Cloud Chrome',
    freshness: 'Slot-throttled runs',
    enrichment: 'Limited / 3rd-party',
    ease: 'Cookie + Phantom setup',
    noExtOption: 'Needs session cookies'
  },
  {
    brand: 'instantdata',
    price: 'Free / Manual only',
    per1k: 'Manual clicking',
    ram: '950 MB+ Local Tab',
    freshness: 'Single page only',
    enrichment: 'None (raw HTML)',
    ease: 'Manual pagination',
    noExtOption: 'Extension-only'
  }
];

export default function WhyUsPage() {
  const navigate = useNavigate();

  return (
    <div style={{ minHeight: '100dvh', position: 'relative', overflow: 'hidden', padding: '92px 20px 80px', background: 'linear-gradient(180deg, #060911 0%, #0b111e 450px, #f8fafc 450px, #f8fafc 100%)' }}>
      <SeoHead
        title="Why Scraper.co.in vs Apollo, Outscraper, Apify & PhantomBuster"
        description="Compare Scraper.co.in head-to-head against Apollo.io, Outscraper, Apify, PhantomBuster, and Instant Data Scraper on price, RAM usage, speed, and live lead accuracy."
        path="/why-us"
      />

      <motion.div
        aria-hidden="true"
        animate={{ scale: [1, 1.1, 1], opacity: [0.45, 0.8, 0.45] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        style={{ position: 'absolute', top: -80, left: '50%', transform: 'translateX(-50%)', width: 680, height: 340, borderRadius: '50%', background: 'radial-gradient(circle, rgba(16,185,129,0.24), transparent 70%)', pointerEvents: 'none' }}
      />

      <div style={{ maxWidth: 1180, margin: '0 auto', position: 'relative', zIndex: 1 }}>
        {/* Hero */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          style={{ textAlign: 'center', color: '#f8fafc', marginBottom: 44 }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 14px', borderRadius: 999, background: 'rgba(16,185,129,0.18)', border: '1px solid rgba(52,211,153,0.4)', color: '#6ee7b7', fontSize: 11.5, fontWeight: 850, marginBottom: 14 }}>
            <Sparkles size={12} /> ENGINEERED TO BEAT LEGACY SCRAPERS ON SPEED, RAM &amp; PRICE
          </span>

          <h1 style={{ fontSize: 'clamp(30px, 4.8vw, 52px)', fontWeight: 900, margin: '0 auto 14px', maxWidth: 860, letterSpacing: '-0.03em', lineHeight: 1.08 }}>
            Why Top Revenue Teams Switch to Scraper.co.in
          </h1>
          <p style={{ maxWidth: 680, margin: '0 auto 24px', color: '#cbd5e1', fontSize: 15.5, lineHeight: 1.65 }}>
            Live multi-engine extraction, 40x lighter Zero-Chromium architecture, built-in Phone + Email + WhatsApp enrichment, and 30% lower cost than Apollo, Outscraper, Apify, and PhantomBuster.
          </p>

          {/* Animated Brand vs Competitor Strip */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <motion.div
              whileHover={{ scale: 1.05 }}
              style={{ padding: '8px 14px', borderRadius: 14, background: 'rgba(16,185,129,0.2)', border: '1.5px solid #34d399', color: '#ffffff' }}
            >
              <CompetitorBadge brand="scraper" size={30} compact />
            </motion.div>
            <span style={{ fontSize: 12, fontWeight: 900, color: '#fbbf24', letterSpacing: '0.1em' }}>VS</span>
            {COMPETITOR_LIST.map((slug, idx) => (
              <motion.div
                key={slug}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 * (idx + 1) }}
                style={{ padding: '7px 12px', borderRadius: 13, background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.14)', color: '#cbd5e1' }}
              >
                <CompetitorBadge brand={slug} size={26} compact />
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* What We Solve Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18, marginBottom: 40 }}>
          {SOLVED_PAINS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.article
                key={item.title}
                initial={{ opacity: 0, y: 22 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.08 }}
                whileHover={{ y: -6 }}
                style={{ background: '#ffffff', borderRadius: 22, padding: 22, border: '1px solid #e2e8f0', boxShadow: '0 14px 32px -18px rgba(15,23,42,0.18)', display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <span style={{ width: 42, height: 42, borderRadius: 13, background: `${item.color}18`, color: item.color, display: 'grid', placeItems: 'center' }}>
                  <Icon size={20} />
                </span>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 850, color: '#0f172a' }}>{item.title}</h2>
                <div style={{ fontSize: 12.5, color: '#991b1b', background: '#fef2f2', padding: '8px 10px', borderRadius: 10, lineHeight: 1.45 }}>
                  <strong>Old way:</strong> {item.problem}
                </div>
                <div style={{ fontSize: 13, color: '#065f46', background: '#ecfdf5', padding: '9px 11px', borderRadius: 10, lineHeight: 1.5, marginTop: 'auto' }}>
                  <strong>Scraper.co.in:</strong> {item.solution}
                </div>
              </motion.article>
            );
          })}
        </div>

        {/* Animated RAM Footprint Benchmark */}
        <section style={{ background: '#0f172a', color: '#f8fafc', borderRadius: 24, padding: '26px 26px', marginBottom: 40, border: '1px solid rgba(52,211,153,0.28)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
            <div>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 850, color: '#34d399', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                <Gauge size={13} /> Engineering Benchmark
              </span>
              <h2 style={{ margin: '4px 0 0', fontSize: 22, fontWeight: 900 }}>RAM Consumption Per Active Extraction Engine</h2>
            </div>
            <span style={{ fontSize: 12.5, color: '#a7f3d0', fontWeight: 700 }}>Lower RAM = Faster Parallelism &amp; Lower Cost Passed to You</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {RAM_BENCHMARKS.map((row, idx) => {
              const pct = Math.max(4, Math.round((row.mb / row.maxMb) * 100));
              return (
                <div key={row.label} style={{ display: 'grid', gridTemplateColumns: 'minmax(190px, 260px) 1fr auto', gap: 14, alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CompetitorBadge brand={row.brand} size={26} showLabel={false} />
                    <span style={{ fontSize: 13, fontWeight: row.brand === 'scraper' ? 850 : 650, color: row.brand === 'scraper' ? '#6ee7b7' : '#cbd5e1' }}>
                      {row.label}
                    </span>
                  </div>
                  <div style={{ height: 14, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                    <motion.div
                      initial={{ width: 0 }}
                      whileInView={{ width: `${pct}%` }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.8, delay: idx * 0.08, ease: [0.16, 1, 0.3, 1] }}
                      style={{ height: '100%', borderRadius: 999, background: row.color }}
                    />
                  </div>
                  <div style={{ textAlign: 'right', minWidth: 115 }}>
                    <strong style={{ fontSize: 13.5, color: row.brand === 'scraper' ? '#34d399' : '#e2e8f0' }}>{row.mb.toLocaleString()} MB</strong>
                    <div style={{ fontSize: 10, fontWeight: 800, color: row.brand === 'scraper' ? '#6ee7b7' : '#94a3b8' }}>{row.tag}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Full Head-to-Head Comparison Table */}
        <section style={{ background: '#ffffff', borderRadius: 24, border: '1px solid #e2e8f0', padding: '24px 22px', marginBottom: 40, boxShadow: '0 14px 36px -20px rgba(15,23,42,0.14)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}>
            <div>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 850, color: '#059669', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                <Layers size={13} /> Side-by-Side Comparison
              </span>
              <h2 style={{ margin: '4px 0 0', fontSize: 22, fontWeight: 900, color: '#0f172a' }}>Scraper.co.in vs Every Major Competitor</h2>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 820, fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569', fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <th style={{ padding: '12px 10px' }}>Platform</th>
                  <th style={{ padding: '12px 10px' }}>Monthly Price</th>
                  <th style={{ padding: '12px 10px' }}>Pay-Per-Scrape</th>
                  <th style={{ padding: '12px 10px' }}>RAM Footprint</th>
                  <th style={{ padding: '12px 10px' }}>Data Freshness</th>
                  <th style={{ padding: '12px 10px' }}>Enrichment</th>
                  <th style={{ padding: '12px 10px' }}>Zero-Ext Server Speed</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON_ROWS.map((row) => (
                  <tr
                    key={row.brand}
                    style={{
                      borderBottom: '1px solid #f1f5f9',
                      background: row.highlight ? 'linear-gradient(90deg, rgba(16,185,129,0.12), rgba(245,158,11,0.08))' : 'transparent',
                      fontWeight: row.highlight ? 750 : 500
                    }}
                  >
                    <td style={{ padding: '14px 10px', color: '#0f172a' }}>
                      <CompetitorBadge brand={row.brand} size={28} compact />
                    </td>
                    <td style={{ padding: '14px 10px', color: row.highlight ? '#047857' : '#334155' }}>{row.price}</td>
                    <td style={{ padding: '14px 10px', color: row.highlight ? '#047857' : '#475569' }}>{row.per1k}</td>
                    <td style={{ padding: '14px 10px', color: row.highlight ? '#047857' : '#475569' }}>{row.ram}</td>
                    <td style={{ padding: '14px 10px', color: row.highlight ? '#047857' : '#475569' }}>{row.freshness}</td>
                    <td style={{ padding: '14px 10px', color: row.highlight ? '#047857' : '#475569' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        {row.highlight ? <CheckCircle2 size={14} color="#059669" /> : <XCircle size={14} color="#94a3b8" />}
                        {row.enrichment}
                      </span>
                    </td>
                    <td style={{ padding: '14px 10px', color: row.highlight ? '#b45309' : '#64748b' }}>{row.noExtOption}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bottom Conversion Banner */}
        <motion.div
          whileHover={{ y: -3 }}
          style={{ padding: '28px 28px', borderRadius: 24, background: 'linear-gradient(135deg, #064e3b, #0f172a)', color: '#ffffff', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 18 }}
        >
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 850, color: '#6ee7b7' }}>
              <ShieldCheck size={14} /> 15-DAY FREE TEST DRIVE · NO CREDIT CARD REQUIRED
            </div>
            <h3 style={{ margin: '6px 0 4px', fontSize: 24, fontWeight: 900 }}>Stop overpaying for stale databases &amp; slow headless browsers.</h3>
            <p style={{ margin: 0, color: '#cbd5e1', fontSize: 14 }}>Run a live sweep in 10 seconds or unlock Dedicated Server RAM with zero browser extensions.</p>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => navigate('/command')}
              style={{ padding: '13px 20px', borderRadius: 13, border: 'none', background: 'linear-gradient(135deg, #10b981, #059669)', color: '#ffffff', fontWeight: 850, fontSize: 14, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7 }}
            >
              <Zap size={15} /> Launch Free Cockpit
            </button>
            <button
              type="button"
              onClick={() => navigate('/pricing')}
              style={{ padding: '13px 20px', borderRadius: 13, border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(255,255,255,0.08)', color: '#ffffff', fontWeight: 850, fontSize: 14, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7 }}
            >
              Compare Pricing <ArrowRight size={15} />
            </button>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
