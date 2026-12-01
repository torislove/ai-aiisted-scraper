import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { Check, Sparkles, Zap, Globe2, Rocket, Building2, Tag, Cpu, ArrowRight, Server, Coins, Clock, MapPin } from 'lucide-react';
import { usePricingCountry } from '../hooks/usePricingCountry';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { formatPlanPrice, PAY_PER_SCRAPE_PACKS, TIME_PASSES, CITY_SCRAPE_PROOFS } from '../data/pricingModels';
import { API_URL } from '../utils/apiConfig';
import SeoHead from '../seo/SeoHead';

const MARKET_NAMES = { IN: 'India', US: 'United States', GB: 'United Kingdom', AU: 'Australia', AE: 'UAE' };
const MARKET_FLAGS = { IN: '🇮🇳', US: '🇺🇸', GB: '🇬🇧', AU: '🇦🇺', AE: '🇦🇪' };

const FALLBACK_PLANS = [
  { id: 'starter', name: 'Starter (15-Day Trial)', priceKey: null, cadence: '15 days free only', blurb: 'Strictly 15-day test drive — auto-expires after 15 days', scrapesLabel: '5 Client + 2 Master scrapes', extensionPolicy: { maxLanes: 4 }, points: ['5 Client + 2 Master scrapes (15 days only)', 'Client + Master unlocked together', 'Up to 4 User-RAM lanes · Auto-expires Day 15'] },
  { id: 'pro', name: 'Pro Growth', priceKey: 'proMonthly', cadence: '/ month', blurb: '40 Full Scrapes / mo — unlimited leads inside each', scrapesLabel: '40 Full Scrapes / mo', popular: true, extensionPolicy: { maxLanes: 10 }, points: ['40 full city/territory scrapes (never per lead)', 'Client + Master unlocked simultaneously', 'Email + Phone + WhatsApp + 10 User-RAM lanes'] },
  { id: 'enterprise', name: 'Enterprise Master', priceKey: 'enterpriseMonthly', cadence: '/ month', blurb: '150 Full Scrapes / mo — state-wide scale', scrapesLabel: '150 Full Scrapes / mo', extensionPolicy: { maxLanes: 16 }, points: ['150 full city/state scrapes (unlimited leads)', 'Client + Master simultaneously (5 Sovereign Countries)', 'Developer API v1 + up to 16 User-RAM lanes'] },
  { id: 'premium_server', name: 'Premium Server Access', priceKey: 'premiumServerMonthly', cadence: '/ month', blurb: '500 Full Scrapes / mo — zero extension, Dedicated Server RAM', scrapesLabel: '500 Full Scrapes / mo', noExtensionRequired: true, extensionPolicy: { maxLanes: 24, bypassExtensionGate: true }, points: ['500 full scrapes/mo — zero browser extension required', 'Client + Master simultaneously on Dedicated Server RAM', 'Zero-queue priority multi-engine speed + 120 req/min API v1'] }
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
  const location = useLocation();
  const { country, setCountry, pricing, markets } = usePricingCountry('IN');
  const { config } = useSiteConfig();
  const [billingMode, setBillingMode] = useState('subscriptions'); // 'subscriptions' | 'passes' | 'scrapes'
  const [annualBilling, setAnnualBilling] = useState(false);
  const [activatingTrial, setActivatingTrial] = useState(false);

  const searchParams = new URLSearchParams(location.search || '');
  const isOnboarding = searchParams.get('onboarding') === '1';
  const isUpgrade = searchParams.get('upgrade') === '1' || searchParams.get('expired') === '1';

  const handleStartFreeTrial = async () => {
    try {
      const raw = localStorage.getItem('scraper.session.v1') || sessionStorage.getItem('scraper.session.v1');
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed?.token) {
        navigate('/signup?plan=starter');
        return;
      }
      setActivatingTrial(true);
      const res = await fetch(`${API_URL}/auth/select-plan`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parsed.token}` },
        body: JSON.stringify({ planId: 'starter' })
      });
      if (res.ok) {
        const data = await res.json();
        const updated = { ...parsed, user: { ...(parsed.user || {}), ...(data.user || {}), planSelected: true } };
        const store = localStorage.getItem('scraper.session.v1') ? localStorage : sessionStorage;
        store.setItem('scraper.session.v1', JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('scraper:auth-changed', { detail: updated }));
      }
      navigate('/?focus=search');
    } catch (_) {
      navigate('/?focus=search');
    } finally {
      setActivatingTrial(false);
    }
  };

  const adminPlans = Array.isArray(config?.pricing?.plans) && config.pricing.plans.length
    ? config.pricing.plans.filter((p) => p.active !== false)
    : FALLBACK_PLANS;
  const timePasses = Array.isArray(config?.pricing?.timePasses) && config.pricing.timePasses.length
    ? config.pricing.timePasses
    : TIME_PASSES;
  const scrapePacks = Array.isArray(config?.pricing?.payPerScrapePacks) && config.pricing.payPerScrapePacks.length
    ? config.pricing.payPerScrapePacks
    : PAY_PER_SCRAPE_PACKS;
  const offer = config?.pricing?.offerBanner || {};
  const discountPct = offer.enabled && Number(offer.discountPct) > 0 ? Number(offer.discountPct) : 0;

  const renderScrapeCards = (items, kind) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 22 }}>
      {items.map((item, idx) => {
        const rawAmount = Number(item.prices?.[country] ?? item.prices?.US ?? 0);
        const finalAmount = rawAmount > 0 && discountPct > 0
          ? Math.max(1, Math.round(rawAmount * (1 - discountPct / 100)))
          : rawAmount;
        const perScrape = item.scrapes > 0 ? (finalAmount / item.scrapes) : finalAmount;
        const perScrapeLabel = perScrape >= 10 ? Math.round(perScrape) : Number(perScrape.toFixed(2));
        const accent = kind === 'passes' ? '#0284c7' : '#059669';
        const Icon = kind === 'passes' ? Clock : Coins;
        return (
          <motion.article
            key={item.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.08 }}
            whileHover={{ y: -7 }}
            style={{
              background: 'rgba(255,255,255,0.97)',
              border: item.popular ? `2px solid ${accent}` : '1px solid #e2e8f0',
              borderRadius: 24,
              padding: 26,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              position: 'relative',
              boxShadow: item.popular ? `0 24px 48px -18px ${accent}44` : '0 10px 26px -14px rgba(15,23,42,0.12)'
            }}
          >
            <span style={{ position: 'absolute', top: 14, right: 14, padding: '3px 10px', borderRadius: 999, background: item.popular ? accent : '#0f172a', color: '#ffffff', fontSize: 10.5, fontWeight: 850 }}>
              {item.badge || 'ONLY SCRAPES'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ width: 40, height: 40, borderRadius: 13, background: `${accent}18`, color: accent, display: 'grid', placeItems: 'center' }}>
                <Icon size={19} />
              </span>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 850, color: '#0f172a' }}>{item.name}</h2>
                <div style={{ fontSize: 12, color: '#64748b' }}>{item.windowLabel || 'Never expires'} · Client + Master</div>
              </div>
            </div>
            <div>
              <div style={{ fontSize: 34, fontWeight: 900, color: '#0f172a', letterSpacing: '-0.03em' }}>
                {formatPlanPrice(finalAmount, country)}
              </div>
              <div style={{ fontSize: 12.5, color: accent, fontWeight: 800 }}>
                {item.scrapes} Full Scrapes · ~{formatPlanPrice(perScrapeLabel, country)}/scrape · Unlimited leads inside
              </div>
            </div>
            <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(item.points || []).map((pt) => (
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
              onClick={() => navigate(`/signup?pack=${encodeURIComponent(item.id)}&country=${encodeURIComponent(country)}`)}
              style={{
                marginTop: 10, padding: '12px 16px', borderRadius: 12, border: 'none',
                background: item.popular ? `linear-gradient(135deg, ${accent}, #10b981)` : 'linear-gradient(135deg, #0f172a, #1e293b)',
                color: '#ffffff', fontSize: 13.5, fontWeight: 800, cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6
              }}
            >
              <span>Get {item.name}</span>
              <ArrowRight size={14} />
            </motion.button>
          </motion.article>
        );
      })}
    </div>
  );

  return (
    <div style={{ minHeight: '100dvh', position: 'relative', overflow: 'hidden', padding: '92px 20px 72px', background: 'linear-gradient(180deg, #060911 0%, #0b111e 420px, #f8fafc 420px, #f8fafc 100%)' }}>
      <SeoHead
        title="Per-Scrape & Hourly Pricing — Never Per Lead | Scraper.co.in"
        description="We charge per scrape, never per lead. Unlock Client and Master simultaneously with 1-Hour, 5-Hour, 1-Week passes, Per-Scrape Packs, or Dedicated Server RAM."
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
        {(isOnboarding || isUpgrade) && (
          <div style={{ marginBottom: 20, padding: '14px 18px', borderRadius: 16, background: 'linear-gradient(135deg, rgba(16,185,129,0.22), rgba(245,158,11,0.18))', border: '1px solid rgba(52,211,153,0.55)', color: '#ecfdf5', textAlign: 'center', fontSize: 13.5, fontWeight: 800 }}>
            {isUpgrade
              ? 'Your 15-day Starter trial has ended — pick any Per-Scrape Pack, Time Pass, or Monthly Plan below to unlock unlimited scraping.'
              : 'Step 2 of 2: Choose the 15-Day Free Trial or any Paid Plan below to unlock your Cockpit.'}
          </div>
        )}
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
          style={{ textAlign: 'center', marginBottom: 28, color: '#f8fafc' }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 14px', borderRadius: 999, background: 'rgba(16,185,129,0.2)', border: '1px solid rgba(52,211,153,0.42)', color: '#6ee7b7', fontSize: 11.5, fontWeight: 850, marginBottom: 12 }}>
            <Sparkles size={12} /> WE CHARGE PER SCRAPE — NEVER PER LEAD · CLIENT + MASTER INCLUDED
          </span>
          <h1 style={{ fontSize: 'clamp(30px, 4.8vw, 50px)', fontWeight: 900, margin: '0 0 10px', letterSpacing: '-0.03em' }}>
            Pay per scrape. Keep every lead.
          </h1>
          <p style={{ maxWidth: 690, margin: '0 auto', color: '#cbd5e1', fontSize: 15, lineHeight: 1.6 }}>
            Whether a single city sweep returns 500 or 22,000+ businesses, it counts as just <strong>1 scrape</strong>. Client &amp; Master run simultaneously on every paid plan and time pass. Free trial is strictly 15 days.
          </p>
        </motion.div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginBottom: 24 }}>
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
                  padding: '8px 16px', borderRadius: 999, cursor: 'pointer', fontWeight: 800, fontSize: 13,
                  border: active ? '2px solid #f59e0b' : '1px solid rgba(255,255,255,0.2)',
                  background: active ? 'linear-gradient(135deg, #0f172a, #1e293b)' : 'rgba(255,255,255,0.95)',
                  color: active ? '#ffffff' : '#0f172a',
                  display: 'inline-flex', alignItems: 'center', gap: 7
                }}
              >
                <span style={{ fontSize: 16 }}>{MARKET_FLAGS[code]}</span>
                <span>{MARKET_NAMES[code]}</span>
              </motion.button>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 28 }}>
          <div style={{ display: 'inline-flex', flexWrap: 'wrap', justifyContent: 'center', padding: 5, borderRadius: 999, background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(255,255,255,0.16)', gap: 6 }}>
            {[
              { id: 'subscriptions', label: 'Monthly Plans', icon: Server, activeBg: 'linear-gradient(135deg, #f59e0b, #d97706)' },
              { id: 'passes', label: '1h · 5h · 1-Week Passes', icon: Clock, activeBg: 'linear-gradient(135deg, #0284c7, #0ea5e9)' },
              { id: 'scrapes', label: 'Pay-Per-Scrape Packs', icon: Coins, activeBg: 'linear-gradient(135deg, #059669, #10b981)' }
            ].map((tab) => {
              const Icon = tab.icon;
              const isAct = billingMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBillingMode(tab.id)}
                  style={{
                    padding: '9px 16px', borderRadius: 999, border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: 12.5,
                    background: isAct ? tab.activeBg : 'transparent',
                    color: isAct ? '#ffffff' : '#cbd5e1',
                    display: 'inline-flex', alignItems: 'center', gap: 6
                  }}
                >
                  <Icon size={14} /> {tab.label}
                </button>
              );
            })}
          </div>
          {billingMode === 'subscriptions' && (
            <button
              type="button"
              onClick={() => setAnnualBilling((v) => !v)}
              style={{
                padding: '9px 15px', borderRadius: 999, cursor: 'pointer', fontWeight: 800, fontSize: 12.5,
                border: annualBilling ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.22)',
                background: annualBilling ? 'rgba(16,185,129,0.2)' : 'rgba(15,23,42,0.75)',
                color: annualBilling ? '#6ee7b7' : '#cbd5e1'
              }}
            >
              {annualBilling ? 'Annual Billing Active · Save 20%' : 'Switch to Annual (Save 20%)'}
            </button>
          )}
        </div>

        {billingMode === 'passes' && renderScrapeCards(timePasses, 'passes')}
        {billingMode === 'scrapes' && renderScrapeCards(scrapePacks, 'scrapes')}
        {billingMode === 'subscriptions' && (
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

              const isFreeStarter = plan.id === 'starter' || finalAmount === 0;
              return (
                <motion.article
                  key={plan.id}
                  initial={{ opacity: 0, y: 24, scale: 0.97 }}
                  animate={isFreeStarter ? { opacity: 1, y: 0, scale: 1, boxShadow: ['0 0 0 2px rgba(16,185,129,0.55), 0 18px 46px -14px rgba(16,185,129,0.45)', '0 0 0 4px rgba(16,185,129,0.9), 0 24px 62px -12px rgba(16,185,129,0.65)', '0 0 0 2px rgba(16,185,129,0.55), 0 18px 46px -14px rgba(16,185,129,0.45)'] } : { opacity: 1, y: 0, scale: 1 }}
                  transition={isFreeStarter ? { boxShadow: { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }, delay: idx * 0.07 } : { delay: idx * 0.07, type: 'spring', stiffness: 220, damping: 22 }}
                  whileHover={{ y: -7, boxShadow: `0 28px 56px -18px ${styleMeta.glow}` }}
                  style={{
                    background: isFreeStarter ? 'linear-gradient(180deg, #ecfdf5 0%, #ffffff 34%)' : 'rgba(255, 255, 255, 0.96)',
                    border: isFreeStarter ? '2.5px solid #10b981' : (plan.popular ? `2px solid ${styleMeta.color}` : '1px solid #e2e8f0'),
                    borderRadius: 24, padding: 24, display: 'flex', flexDirection: 'column', gap: 14, position: 'relative',
                    boxShadow: plan.popular ? `0 22px 48px -18px ${styleMeta.glow}` : '0 10px 26px -14px rgba(15,23,42,0.12)'
                  }}
                >
                  {isFreeStarter && (
                    <span style={{ position: 'absolute', top: 14, right: 14, padding: '4px 11px', borderRadius: 999, background: 'linear-gradient(135deg, #059669, #10b981)', color: '#ffffff', fontSize: 10.5, fontWeight: 900, letterSpacing: '0.04em', boxShadow: '0 6px 18px -4px rgba(16,185,129,0.65)' }}>
                      TRY FREE FIRST · THEN PAY
                    </span>
                  )}
                  {!isFreeStarter && plan.popular && (
                    <span style={{ position: 'absolute', top: 14, right: 14, padding: '3px 10px', borderRadius: 999, background: styleMeta.color, color: '#ffffff', fontSize: 10.5, fontWeight: 850 }}>
                      POPULAR
                    </span>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ width: 40, height: 40, borderRadius: 13, background: `${styleMeta.color}18`, color: styleMeta.color, display: 'grid', placeItems: 'center' }}>
                      <Icon size={19} />
                    </span>
                    <div>
                      <h2 style={{ margin: 0, fontSize: 17.5, fontWeight: 850, color: '#0f172a' }}>{plan.name}</h2>
                      <div style={{ fontSize: 12, color: '#64748b' }}>{plan.scrapesLabel || plan.blurb}</div>
                    </div>
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 33, fontWeight: 900, color: '#0f172a', letterSpacing: '-0.03em' }}>
                        {finalAmount === 0 ? 'Free' : formatPlanPrice(finalAmount, country)}
                      </span>
                      {rawAmount > finalAmount && (
                        <span style={{ fontSize: 15, color: '#94a3b8', textDecoration: 'line-through', fontWeight: 700 }}>
                          {formatPlanPrice(rawAmount, country)}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{plan.cadence} · {pricing.currency}</div>
                  </div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 9, background: (plan.noExtensionRequired || plan.id === 'premium_server') ? '#fef3c7' : '#ecfdf5', color: (plan.noExtensionRequired || plan.id === 'premium_server') ? '#b45309' : '#047857', fontSize: 11.5, fontWeight: 800, width: 'fit-content' }}>
                    {(plan.noExtensionRequired || plan.id === 'premium_server') ? (
                      <><Server size={12} /> No Extension Needed · Dedicated Server RAM</>
                    ) : (
                      <><Cpu size={12} /> Client + Master · Up to {lanes} Lanes</>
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
                    disabled={finalAmount === 0 && activatingTrial}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => (finalAmount === 0 ? handleStartFreeTrial() : navigate(`/signup?plan=${encodeURIComponent(plan.id)}&billing=${annualBilling ? 'annual' : 'monthly'}&country=${encodeURIComponent(country)}`))}
                    style={{
                      marginTop: 10, padding: '12px 16px', borderRadius: 12, border: 'none',
                      background: plan.popular ? 'linear-gradient(135deg, #d97706, #f59e0b)' : 'linear-gradient(135deg, #0f172a, #1e293b)',
                      color: '#ffffff', fontSize: 13.5, fontWeight: 800, cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6
                    }}
                  >
                    <span>{finalAmount === 0 ? (activatingTrial ? 'Activating 15-Day Trial...' : 'Start 15-Day Free Trial') : `Unlock ${plan.name}`}</span>
                    <ArrowRight size={14} />
                  </motion.button>
                </motion.article>
              );
            })}
          </div>
        )}

        {/* Live City Scrape Proof Banner (New York Doctors & Hyderabad Doctors) */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          style={{ marginTop: 34, padding: '24px 26px', borderRadius: 22, background: 'linear-gradient(135deg, #060911, #0f172a)', border: '1px solid rgba(52,211,153,0.32)', color: '#f8fafc' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
            <div>
              <span style={{ fontSize: 11, fontWeight: 850, color: '#34d399', letterSpacing: '0.08em', textTransform: 'uppercase' }}>Real City Proof · Per Scrape vs Per Lead</span>
              <h2 style={{ margin: '4px 0 0', fontSize: 21, fontWeight: 900 }}>1 Full City Scrape vs Legacy Per-Lead Billing</h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/why-us')}
              style={{ background: 'rgba(16,185,129,0.16)', border: '1px solid rgba(52,211,153,0.4)', color: '#6ee7b7', borderRadius: 10, padding: '8px 13px', fontWeight: 800, fontSize: 12.5, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              Compare All Competitors <ArrowRight size={13} />
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16 }}>
            {CITY_SCRAPE_PROOFS.map((proof) => (
              <div key={proof.city} style={{ padding: 18, borderRadius: 16, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 850, fontSize: 15, color: '#ffffff' }}>
                    <MapPin size={15} color="#34d399" /> {proof.query} in {proof.city}
                  </span>
                  <span style={{ padding: '3px 9px', borderRadius: 999, background: 'rgba(16,185,129,0.2)', color: '#6ee7b7', fontSize: 11.5, fontWeight: 850 }}>
                    {proof.estimatedCount} leads
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
                  <div style={{ padding: 10, borderRadius: 11, background: 'rgba(16,185,129,0.14)', border: '1px solid rgba(52,211,153,0.35)' }}>
                    <div style={{ fontSize: 10.5, fontWeight: 800, color: '#6ee7b7' }}>SCRAPER.CO.IN (1 SCRAPE)</div>
                    <div style={{ fontSize: 20, fontWeight: 900, color: '#ffffff', marginTop: 2 }}>{proof.ourCost[country] || proof.ourCost.US}</div>
                  </div>
                  <div style={{ padding: 10, borderRadius: 11, background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(248,113,113,0.25)' }}>
                    <div style={{ fontSize: 10.5, fontWeight: 800, color: '#fca5a5' }}>OUTSCRAPER / APOLLO</div>
                    <div style={{ fontSize: 20, fontWeight: 900, color: '#cbd5e1', textDecoration: 'line-through', marginTop: 2 }}>{proof.competitorCost[country] || proof.competitorCost.US}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </motion.section>
      </div>
    </div>
  );
}
