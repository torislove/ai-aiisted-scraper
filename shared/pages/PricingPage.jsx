import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { Check, Sparkles, Zap, Globe2, Rocket, Building2, Tag, Cpu, ArrowRight, Server, Coins } from 'lucide-react';
import { usePricingCountry } from '../hooks/usePricingCountry';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { formatPlanPrice, PAY_PER_SCRAPE_PACKS } from '../data/pricingModels';
import SeoHead from '../seo/SeoHead';

const MARKET_NAMES = { IN: 'India', US: 'United States', GB: 'United Kingdom', AU: 'Australia', AE: 'UAE' };
const MARKET_FLAGS = { IN: '🇮🇳', US: '🇺🇸', GB: '🇬🇧', AU: '🇦🇺', AE: '🇦🇪' };

const FALLBACK_PLANS = [
  { id: 'starter', name: 'Starter', priceKey: null, cadence: '15 days free', blurb: 'Try both workflows', extensionPolicy: { maxLanes: 4 }, points: ['5 Client searches', '2 bounded Master samples', 'Up to 4 User-RAM lanes'] },
  { id: 'pro', name: 'Pro', priceKey: 'proMonthly', cadence: '/ month', blurb: 'Repeat local-area research', popular: true, extensionPolicy: { maxLanes: 10 }, points: ['Client workspace', 'Email + Phone + WhatsApp enrichment', 'Up to 10 User-RAM lanes'] },
  { id: 'enterprise', name: 'Enterprise', priceKey: 'enterpriseMonthly', cadence: '/ month', blurb: 'District and state scale', extensionPolicy: { maxLanes: 16 }, points: ['Client + Master workspaces', 'State-wide territory sweeps + API v1', 'Up to 16 User-RAM lanes'] },
  { id: 'premium_server', name: 'Premium Server Access', priceKey: 'premiumServerMonthly', cadence: '/ month', blurb: 'Priority access — no extension needed, 100% server RAM speed', noExtensionRequired: true, extensionPolicy: { maxLanes: 24, bypassExtensionGate: true }, points: ['Zero browser extension required (any device)', 'Dedicated Server RAM & zero-queue priority compute', 'Max Gosom + TLS throughput + 120 req/min API v1'] }
];

const PLAN_STYLE = {
  starter: { icon: Zap, color: '#0284c7', glow: 'rgba(2,132,199,0.22)' },
  hourly: { icon: Globe2, color: '#059669', glow: 'rgba(5,150,105,0.22)' },
  pro: { icon: Rocket, color: '#d97706', glow: 'rgba(217,119,6,0.3)' },
  enterprise: { icon: Building2, color: '#0f172a', glow: 'rgba(15,23,42,0.24)' },
  premium_server: { icon: Server, color: '#059669', glow: 'rgba(5,150,105,0.34)' }
};

export default function PricingPage() {
  const navigate = useNavigate();
  const { country, setCountry, pricing, markets } = usePricingCountry('IN');
  const { config } = useSiteConfig();
  const [billingMode, setBillingMode] = useState('subscriptions'); // 'subscriptions' | 'credits'
  const [annualBilling, setAnnualBilling] = useState(false);
  const [calcLeads, setCalcLeads] = useState(10000);

  const adminPlans = Array.isArray(config?.pricing?.plans) && config.pricing.plans.length
    ? config.pricing.plans.filter((p) => p.active !== false)
    : FALLBACK_PLANS;
  const creditPacks = Array.isArray(config?.pricing?.payPerScrapePacks) && config.pricing.payPerScrapePacks.length
    ? config.pricing.payPerScrapePacks
    : PAY_PER_SCRAPE_PACKS;
  const offer = config?.pricing?.offerBanner || {};
  const discountPct = offer.enabled && Number(offer.discountPct) > 0 ? Number(offer.discountPct) : 0;

  return (
    <div style={{ minHeight: '100dvh', position: 'relative', overflow: 'hidden', padding: '92px 20px 72px', background: 'linear-gradient(180deg, #060911 0%, #0b111e 380px, #f8fafc 380px, #f8fafc 100%)' }}>
      <SeoHead
        title="Pricing for five markets | Scraper.co.in"
        description="Starter, Hourly, Pro and Enterprise access for India, the US, the UK, Australia and the UAE."
        path="/pricing"
      />

      <motion.div
        aria-hidden="true"
        animate={{ x: [0, 24, 0], y: [0, -14, 0] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        style={{ position: 'absolute', top: -80, left: '12%', width: 420, height: 280, borderRadius: '50%', background: 'radial-gradient(circle, rgba(245,158,11,0.22), transparent 70%)', pointerEvents: 'none' }}
      />
      <motion.div
        aria-hidden="true"
        animate={{ x: [0, -24, 0], y: [0, 16, 0] }}
        transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
        style={{ position: 'absolute', top: -40, right: '10%', width: 420, height: 280, borderRadius: '50%', background: 'radial-gradient(circle, rgba(16,185,129,0.2), transparent 70%)', pointerEvents: 'none' }}
      />

      <div style={{ maxWidth: 1180, margin: '0 auto', position: 'relative', zIndex: 1 }}>
        <AnimatePresence>
          {offer.enabled && offer.headline && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              style={{ marginBottom: 24, padding: '12px 18px', borderRadius: 16, background: 'linear-gradient(135deg, rgba(245,158,11,0.22), rgba(16,185,129,0.2))', border: '1px solid rgba(251,191,36,0.5)', color: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, backdropFilter: 'blur(14px)' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Tag size={16} color="#fbbf24" />
                <strong style={{ fontSize: 14 }}>{offer.headline}</strong>
                {discountPct > 0 && (
                  <span style={{ padding: '2px 9px', borderRadius: 999, background: '#10b981', color: '#ffffff', fontSize: 11, fontWeight: 850 }}>
                    SAVE {discountPct}%
                  </span>
                )}
              </div>
              {offer.couponCode && (
                <span style={{ padding: '4px 10px', borderRadius: 8, background: 'rgba(15,23,42,0.78)', border: '1px dashed rgba(251,191,36,0.65)', fontFamily: 'monospace', fontSize: 12, fontWeight: 800, color: '#fde68a' }}>
                  CODE: {offer.couponCode}
                </span>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          style={{ textAlign: 'center', marginBottom: 34, color: '#f8fafc' }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 13px', borderRadius: 999, background: 'rgba(251,191,36,0.16)', border: '1px solid rgba(251,191,36,0.38)', color: '#fde68a', fontSize: 11.5, fontWeight: 800, marginBottom: 12 }}>
            <Sparkles size={12} /> 5-Market Live Pricing · {pricing.currency} ({pricing.symbol.trim()})
          </span>
          <h1 style={{ fontSize: 'clamp(30px, 4.8vw, 50px)', fontWeight: 900, margin: '0 0 10px', letterSpacing: '-0.03em' }}>
            Simple access for five markets.
          </h1>
          <p style={{ maxWidth: 640, margin: '0 auto', color: '#cbd5e1', fontSize: 15, lineHeight: 1.6 }}>
            Accurate local currency rates for India (₹), US ($), UK (£), Australia (A$), and UAE (AED). Browser extension lanes sync automatically from your plan.
          </p>
        </motion.div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginBottom: 36 }}>
          {markets.map((code) => {
            const active = country === code;
            return (
              <motion.button
                key={code}
                type="button"
                whileHover={{ y: -2, scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => setCountry(code)}
                style={{
                  padding: '9px 17px',
                  borderRadius: 999,
                  border: active ? '2px solid #f59e0b' : '1px solid rgba(255,255,255,0.2)',
                  background: active ? 'linear-gradient(135deg, #0f172a, #1e293b)' : 'rgba(255,255,255,0.95)',
                  color: active ? '#ffffff' : '#0f172a',
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                  boxShadow: active ? '0 10px 26px -8px rgba(245,158,11,0.45)' : '0 4px 12px -4px rgba(15,23,42,0.16)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7
                }}
              >
                <span style={{ fontSize: 16 }}>{MARKET_FLAGS[code]}</span>
                <span>{MARKET_NAMES[code]}</span>
              </motion.button>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 26 }}>
          <div style={{ display: 'inline-flex', padding: 5, borderRadius: 999, background: 'rgba(15,23,42,0.85)', border: '1px solid rgba(255,255,255,0.16)', gap: 6 }}>
            <button
              type="button"
              onClick={() => setBillingMode('subscriptions')}
              style={{
                padding: '9px 18px', borderRadius: 999, border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: 13,
                background: billingMode === 'subscriptions' ? 'linear-gradient(135deg, #f59e0b, #d97706)' : 'transparent',
                color: billingMode === 'subscriptions' ? '#ffffff' : '#cbd5e1',
                display: 'inline-flex', alignItems: 'center', gap: 6
              }}
            >
              <Server size={14} /> Monthly &amp; Premium Server
            </button>
            <button
              type="button"
              onClick={() => setBillingMode('credits')}
              style={{
                padding: '9px 18px', borderRadius: 999, border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: 13,
                background: billingMode === 'credits' ? 'linear-gradient(135deg, #059669, #10b981)' : 'transparent',
                color: billingMode === 'credits' ? '#ffffff' : '#cbd5e1',
                display: 'inline-flex', alignItems: 'center', gap: 6
              }}
            >
              <Coins size={14} /> Pay-Per-Scrape Credits
            </button>
          </div>
          {billingMode === 'subscriptions' && (
            <button
              type="button"
              onClick={() => setAnnualBilling((v) => !v)}
              style={{
                padding: '9px 15px', borderRadius: 999, cursor: 'pointer', fontWeight: 800, fontSize: 12.5,
                border: annualBilling ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.22)',
                background: annualBilling ? 'rgba(16,185,129,0.2)' : 'rgba(15,23,42,0.75)',
                color: annualBilling ? '#6ee7b7' : '#cbd5e1',
                display: 'inline-flex', alignItems: 'center', gap: 6
              }}
            >
              <span>{annualBilling ? 'Annual Billing Active · Save 20%' : 'Switch to Annual (Save 20%)'}</span>
            </button>
          )}
        </div>

        {billingMode === 'credits' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 22 }}>
            {creditPacks.map((pack, idx) => {
              const rawAmount = Number(pack.prices?.[country] ?? pack.prices?.US ?? 0);
              const finalAmount = rawAmount > 0 && discountPct > 0
                ? Math.max(1, Math.round(rawAmount * (1 - discountPct / 100)))
                : rawAmount;
              const per1k = pack.leads > 0 ? Math.round((finalAmount / pack.leads) * 1000) : finalAmount;
              return (
                <motion.article
                  key={pack.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.08 }}
                  whileHover={{ y: -7 }}
                  style={{
                    background: 'rgba(255,255,255,0.97)',
                    border: pack.popular ? '2px solid #059669' : '1px solid #e2e8f0',
                    borderRadius: 24,
                    padding: 26,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                    position: 'relative',
                    boxShadow: pack.popular ? '0 24px 48px -18px rgba(5,150,105,0.3)' : '0 10px 26px -14px rgba(15,23,42,0.12)'
                  }}
                >
                  <span style={{ position: 'absolute', top: 14, right: 14, padding: '3px 10px', borderRadius: 999, background: pack.popular ? '#059669' : '#0f172a', color: '#ffffff', fontSize: 10.5, fontWeight: 850 }}>
                    {pack.badge || 'PAY PER SCRAPE'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ width: 40, height: 40, borderRadius: 13, background: 'rgba(5,150,105,0.14)', color: '#059669', display: 'grid', placeItems: 'center' }}>
                      <Coins size={19} />
                    </span>
                    <div>
                      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 850, color: '#0f172a' }}>{pack.name}</h2>
                      <div style={{ fontSize: 12, color: '#64748b' }}>{pack.blurb}</div>
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 34, fontWeight: 900, color: '#0f172a', letterSpacing: '-0.03em' }}>
                      {formatPlanPrice(finalAmount, country)}
                    </div>
                    <div style={{ fontSize: 12, color: '#059669', fontWeight: 750 }}>
                      One-time · ~{formatPlanPrice(per1k, country)} per 1,000 verified leads
                    </div>
                  </div>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {(pack.points || []).map((pt) => (
                      <li key={pt} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, color: '#334155', lineHeight: 1.45 }}>
                        <Check size={15} color="#059669" style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => navigate(`/signup?pack=${encodeURIComponent(pack.id)}&country=${encodeURIComponent(country)}`)}
                    style={{
                      marginTop: 10, padding: '12px 16px', borderRadius: 12, border: 'none',
                      background: pack.popular ? 'linear-gradient(135deg, #059669, #10b981)' : 'linear-gradient(135deg, #0f172a, #1e293b)',
                      color: '#ffffff', fontSize: 13.5, fontWeight: 800, cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6
                    }}
                  >
                    <span>Buy {pack.name}</span>
                    <ArrowRight size={14} />
                  </motion.button>
                </motion.article>
              );
            })}
          </div>
        ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(245px, 1fr))', gap: 20 }}>
          {adminPlans.map((plan, idx) => {
            const styleMeta = PLAN_STYLE[plan.id] || PLAN_STYLE.pro;
            const Icon = styleMeta.icon;
            const rawMonthly = plan.prices && plan.prices[country] !== undefined
              ? Number(plan.prices[country])
              : (plan.priceKey ? Number(pricing[plan.priceKey] || 0) : 0);
            const isMonthlyPlan = rawMonthly > 0 && String(plan.cadence || '').includes('month');
            const rawAmount = isMonthlyPlan && annualBilling ? Math.round(rawMonthly * 0.8) : rawMonthly;
            const finalAmount = rawAmount > 0 && discountPct > 0
              ? Math.max(1, Math.round(rawAmount * (1 - discountPct / 100)))
              : rawAmount;
            const lanes = Number(plan.extensionPolicy?.maxLanes || 4);

            return (
              <motion.article
                key={plan.id}
                initial={{ opacity: 0, y: 24, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: idx * 0.08, type: 'spring', stiffness: 220, damping: 22 }}
                whileHover={{ y: -7, boxShadow: `0 28px 56px -18px ${styleMeta.glow}` }}
                style={{
                  background: 'rgba(255, 255, 255, 0.96)',
                  backdropFilter: 'blur(18px)',
                  border: plan.popular ? `2px solid ${styleMeta.color}` : '1px solid #e2e8f0',
                  borderRadius: 24,
                  padding: 24,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                  position: 'relative',
                  boxShadow: plan.popular ? `0 22px 48px -18px ${styleMeta.glow}` : '0 10px 26px -14px rgba(15,23,42,0.12)'
                }}
              >
                {plan.popular && (
                  <span style={{ position: 'absolute', top: 14, right: 14, padding: '3px 10px', borderRadius: 999, background: styleMeta.color, color: '#ffffff', fontSize: 10.5, fontWeight: 850 }}>
                    POPULAR
                  </span>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ width: 40, height: 40, borderRadius: 13, background: `${styleMeta.color}18`, color: styleMeta.color, display: 'grid', placeItems: 'center' }}>
                    <Icon size={19} />
                  </span>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 18, fontWeight: 850, color: '#0f172a' }}>{plan.name}</h2>
                    <div style={{ fontSize: 12, color: '#64748b' }}>{plan.blurb}</div>
                  </div>
                </div>

                <div>
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={`${plan.id}-${country}-${finalAmount}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2 }}
                      style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}
                    >
                      <span style={{ fontSize: 33, fontWeight: 900, color: '#0f172a', letterSpacing: '-0.03em' }}>
                        {finalAmount === 0 ? 'Free' : formatPlanPrice(finalAmount, country)}
                      </span>
                      {rawAmount > finalAmount && (
                        <span style={{ fontSize: 15, color: '#94a3b8', textDecoration: 'line-through', fontWeight: 700 }}>
                          {formatPlanPrice(rawAmount, country)}
                        </span>
                      )}
                    </motion.div>
                  </AnimatePresence>
                  <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{plan.cadence} · {pricing.currency}</div>
                </div>

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 9, background: (plan.noExtensionRequired || plan.id === 'premium_server') ? '#fef3c7' : '#ecfdf5', color: (plan.noExtensionRequired || plan.id === 'premium_server') ? '#b45309' : '#047857', fontSize: 11.5, fontWeight: 800, width: 'fit-content' }}>
                  {(plan.noExtensionRequired || plan.id === 'premium_server') ? (
                    <><Server size={12} /> No Extension Needed · Dedicated Server RAM</>
                  ) : (
                    <><Cpu size={12} /> Up to {lanes} User-RAM Lanes</>
                  )}
                </div>

                <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {(plan.points || []).map((pt) => (
                    <li key={pt} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, color: '#334155', lineHeight: 1.45 }}>
                      <Check size={15} color="#059669" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>

                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => navigate(finalAmount === 0 ? '/command' : `/signup?plan=${encodeURIComponent(plan.id)}&billing=${annualBilling ? 'annual' : 'monthly'}&country=${encodeURIComponent(country)}`)}
                  style={{
                    marginTop: 10,
                    padding: '12px 16px',
                    borderRadius: 12,
                    border: 'none',
                    background: plan.popular ? 'linear-gradient(135deg, #d97706, #f59e0b)' : 'linear-gradient(135deg, #0f172a, #1e293b)',
                    color: '#ffffff',
                    fontSize: 13.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6
                  }}
                >
                  <span>{finalAmount === 0 ? 'Start Free in Cockpit' : `Request ${plan.name} Access`}</span>
                  <ArrowRight size={14} />
                </motion.button>
              </motion.article>
            );
          })}
        </div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          style={{ marginTop: 34, padding: '24px 26px', borderRadius: 22, background: 'linear-gradient(135deg, #060911, #0f172a)', border: '1px solid rgba(52,211,153,0.28)', color: '#f8fafc', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 20, alignItems: 'center' }}
        >
          <div>
            <div style={{ fontSize: 11, fontWeight: 850, color: '#34d399', letterSpacing: '0.08em', textTransform: 'uppercase' }}>Live Savings Calculator</div>
            <div style={{ fontSize: 20, fontWeight: 900, marginTop: 4 }}>30% less than Apollo &amp; Outscraper</div>
            <label style={{ display: 'block', marginTop: 12, fontSize: 12.5, color: '#cbd5e1', fontWeight: 700 }}>
              Monthly Volume: <strong style={{ color: '#fbbf24' }}>{calcLeads.toLocaleString()} enriched leads</strong>
              <input
                type="range"
                min={1000}
                max={50000}
                step={1000}
                value={calcLeads}
                onChange={(e) => setCalcLeads(Number(e.target.value))}
                style={{ width: '100%', marginTop: 8, accentColor: '#10b981', cursor: 'pointer' }}
              />
            </label>
          </div>
          <div style={{ padding: 16, borderRadius: 16, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(52,211,153,0.35)' }}>
            <div style={{ fontSize: 11.5, color: '#6ee7b7', fontWeight: 800 }}>SCRAPER.CO.IN RECOMMENDED</div>
            <div style={{ fontSize: 26, fontWeight: 900, marginTop: 4 }}>
              {formatPlanPrice(calcLeads <= 5000 ? pricing.proMonthly : calcLeads <= 20000 ? pricing.enterpriseMonthly : pricing.premiumServerMonthly, country)}
              <span style={{ fontSize: 13, fontWeight: 600, color: '#cbd5e1' }}> /mo</span>
            </div>
            <div style={{ fontSize: 12, color: '#a7f3d0', marginTop: 4 }}>
              Includes Phone + Email + WhatsApp + Zero-Chromium Speed
            </div>
          </div>
          <div style={{ padding: 16, borderRadius: 16, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)' }}>
            <div style={{ fontSize: 11.5, color: '#fde68a', fontWeight: 800 }}>OUTSCRAPER / APOLLO EQUIVALENT</div>
            <div style={{ fontSize: 24, fontWeight: 900, marginTop: 4, textDecoration: 'line-through', color: '#94a3b8' }}>
              {formatPlanPrice(Math.round((calcLeads <= 5000 ? pricing.proMonthly : calcLeads <= 20000 ? pricing.enterpriseMonthly : pricing.premiumServerMonthly) * 1.45), country)}
              <span style={{ fontSize: 13, fontWeight: 600 }}> /mo</span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/why-us')}
              style={{ marginTop: 8, background: 'transparent', border: 'none', color: '#34d399', fontWeight: 800, fontSize: 12.5, padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              See full competitor breakdown <ArrowRight size={13} />
            </button>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
