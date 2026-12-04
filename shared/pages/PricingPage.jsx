import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Check, Zap, Globe2, Rocket, Building2, Tag, Cpu, ArrowRight, Server, Coins, Clock, MapPin, Code2 } from 'lucide-react';
import { usePricingCountry } from '../hooks/usePricingCountry';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { formatPlanPrice, PAY_PER_SCRAPE_PACKS, TIME_PASSES, CITY_SCRAPE_PROOFS, API_PLANS, API_CREDIT_PACKS } from '../data/pricingModels';
import { API_URL } from '../utils/apiConfig';
import SingleScreenShell from '../ui/SingleScreenShell';
import SeoHead from '../seo/SeoHead';

const MARKET_NAMES = { IN: 'India', US: 'United States', GB: 'United Kingdom', AU: 'Australia', AE: 'UAE' };

const FALLBACK_PLANS = [
  { id: 'starter', name: 'Free Starter', priceKey: null, cadence: '5 Client + 1 Master free', scrapesLabel: '5 Client + 1 Master scrape', extensionPolicy: { maxLanes: 4 }, points: ['5 free Client city scrapes (unlimited leads)', '1 free Master District/County scrape included', 'No 15-day time expiry · Promo codes supported'] },
  { id: 'pro', name: 'Pro Growth', priceKey: 'proMonthly', cadence: '/ month', scrapesLabel: '40 Full Scrapes / mo', popular: true, extensionPolicy: { maxLanes: 10 }, points: ['40 full city scrapes (never per lead)', 'Client + Master unlocked simultaneously', 'Email + Phone + WhatsApp + 10 lanes'] },
  { id: 'enterprise', name: 'Enterprise Master', priceKey: 'enterpriseMonthly', cadence: '/ month', scrapesLabel: '150 Full Scrapes / mo', extensionPolicy: { maxLanes: 16 }, points: ['150 full city/state scrapes (unlimited leads)', 'Client + Master (5 Sovereign Countries)', 'Developer API v1 + 16 User-RAM lanes'] },
  { id: 'premium_server', name: 'Premium Server Access', priceKey: 'premiumServerMonthly', cadence: '/ month', scrapesLabel: '500 Full Scrapes / mo', noExtensionRequired: true, extensionPolicy: { maxLanes: 24, bypassExtensionGate: true }, points: ['500 scrapes/mo — zero extension needed', 'Dedicated Server RAM · Client + Master', 'Priority multi-engine + 120 req/min API v1'] }
];

const PLAN_STYLE = {
  starter: { icon: Zap, color: '#0284c7' },
  hourly: { icon: Globe2, color: '#059669' },
  pro: { icon: Rocket, color: '#d97706' },
  enterprise: { icon: Building2, color: '#0f172a' },
  premium_server: { icon: Server, color: '#059669' }
};

export default function PricingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { country, setCountry, pricing, markets } = usePricingCountry('IN');
  const { config } = useSiteConfig();
  const searchParams = new URLSearchParams(location.search || '');
  const initialTab = searchParams.get('tab') === 'api' ? 'api' : 'subscriptions';
  const [billingMode, setBillingMode] = useState(initialTab); // 'subscriptions' | 'passes' | 'scrapes' | 'api' | 'proof'
  const [annualBilling, setAnnualBilling] = useState(false);
  const [activatingTrial, setActivatingTrial] = useState(false);
  const [checkoutPlanId, setCheckoutPlanId] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('lp_active_promo') || 'null'); } catch (_) { return null; }
  });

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
        cache: 'no-store',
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

  const handlePaidCheckout = async (planId) => {
    setCheckoutError('');
    const raw = localStorage.getItem('scraper.session.v1') || sessionStorage.getItem('scraper.session.v1');
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed?.token) {
      navigate(`/signup?plan=${encodeURIComponent(planId)}&billing=${annualBilling ? 'annual' : 'monthly'}&country=${encodeURIComponent(country)}`);
      return;
    }
    const promo = activePromoForCc?.code || '';
    try {
      setCheckoutPlanId(planId);
      if (country === 'IN') {
        const ordRes = await fetch(`${API_URL}/payments/razorpay/create-order`, {
          method: 'POST',
          cache: 'no-store',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parsed.token}` },
          body: JSON.stringify({ planId, country, promoCode: promo })
        });
        const ord = await ordRes.json();
        if (!ordRes.ok || !ord.orderId) throw new Error(ord.error || 'Could not initialize Razorpay checkout.');
        if (!window.Razorpay) {
          await new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://checkout.razorpay.com/v1/checkout.js';
            s.onload = resolve;
            s.onerror = () => reject(new Error('Failed to load Razorpay SDK'));
            document.head.appendChild(s);
          });
        }
        const rzp = new window.Razorpay({
          key: ord.keyId,
          amount: ord.amount,
          currency: ord.currency,
          name: 'Scraper.co.in',
          description: ord.planName || planId,
          order_id: ord.orderId,
          handler: async (resp) => {
            const vRes = await fetch(`${API_URL}/payments/razorpay/verify`, {
              method: 'POST',
              cache: 'no-store',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parsed.token}` },
              body: JSON.stringify(resp)
            });
            const vData = await vRes.json();
            if (!vRes.ok || !vData.verified) { setCheckoutError(vData.error || 'Payment verification failed'); return; }
            const updated = { ...parsed, user: { ...(parsed.user || {}), ...(vData.user || {}), planSelected: true } };
            (localStorage.getItem('scraper.session.v1') ? localStorage : sessionStorage).setItem('scraper.session.v1', JSON.stringify(updated));
            window.dispatchEvent(new CustomEvent('scraper:auth-changed', { detail: updated }));
            navigate('/?focus=search');
          }
        });
        rzp.open();
        return;
      }
      const stRes = await fetch(`${API_URL}/payments/stripe/create-session`, {
        method: 'POST',
        cache: 'no-store',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parsed.token}` },
        body: JSON.stringify({ planId, country, promoCode: promo })
      });
      const st = await stRes.json();
      if (!stRes.ok || !st.url) throw new Error(st.error || 'Could not initialize Stripe checkout.');
      window.location.href = st.url;
    } catch (err) {
      setCheckoutError(err.message || 'Checkout failed.');
    } finally {
      setCheckoutPlanId('');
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
  const apiPlans = Array.isArray(config?.pricing?.apiPlans) && config.pricing.apiPlans.length
    ? config.pricing.apiPlans
    : API_PLANS;
  const offer = config?.pricing?.offerBanner || {};
  const paidComingSoon = config?.pricing?.paidPlansComingSoon !== false;
  const activePromoForCc = appliedPromo && (!appliedPromo.country || appliedPromo.country === 'ALL' || appliedPromo.country === country)
    ? appliedPromo
    : null;
  const discountPct = activePromoForCc && Number(activePromoForCc.discountPct) > 0
    ? Number(activePromoForCc.discountPct)
    : (offer.enabled && Number(offer.discountPct) > 0 ? Number(offer.discountPct) : 0);

  const applyPromoCode = async (e) => {
    e.preventDefault();
    const target = promoCodeInput.trim().toUpperCase();
    if (!target) return;
    try {
      const res = await fetch(`${API_URL}/promo/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: target, country })
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setAppliedPromo(data);
        try { sessionStorage.setItem('lp_active_promo', JSON.stringify(data)); } catch (_) {}
      }
    } catch (_) {}
  };

  const headerRight = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <select
        id="pricingMarketSelect"
        name="pricingMarket"
        aria-label="Select pricing market"
        value={country}
        onChange={(e) => setCountry(e.target.value)}
        style={{ height: 32, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0b1220', fontSize: 12, fontWeight: 700 }}
      >
        {markets.map((code) => (
          <option key={code} value={code}>{code} · {MARKET_NAMES[code] || code}</option>
        ))}
      </select>
      {billingMode === 'subscriptions' && (
        <button
          type="button"
          onClick={() => setAnnualBilling((v) => !v)}
          style={{
            height: 32,
            padding: '0 10px',
            borderRadius: 8,
            border: annualBilling ? '1px solid #059669' : '1px solid #cbd5e1',
            background: annualBilling ? '#ecfdf5' : '#ffffff',
            color: annualBilling ? '#047857' : '#334155',
            fontSize: 11.5,
            fontWeight: 750,
            cursor: 'pointer'
          }}
        >
          {annualBilling ? 'Annual -20% Active' : 'Annual (-20%)'}
        </button>
      )}
    </div>
  );

  const renderScrapeCards = (items, kind) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 245px), 1fr))', gap: 14 }}>
      {items.map((item) => {
        const rawAmount = Number(item.prices?.[country] ?? item.prices?.US ?? 0);
        const finalAmount = rawAmount > 0 && discountPct > 0 ? Math.max(1, Math.round(rawAmount * (1 - discountPct / 100))) : rawAmount;
        const perScrape = item.scrapes > 0 ? (finalAmount / item.scrapes) : finalAmount;
        const perScrapeLabel = perScrape >= 10 ? Math.round(perScrape) : Number(perScrape.toFixed(2));
        const Icon = kind === 'passes' ? Clock : Coins;
        return (
          <article key={item.id} style={{ background: '#ffffff', border: item.popular ? '2px solid #d97706' : '1px solid #e2e8f0', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ width: 34, height: 34, borderRadius: 10, background: kind === 'passes' ? '#f0f9ff' : '#ecfdf5', color: kind === 'passes' ? '#0284c7' : '#059669', display: 'grid', placeItems: 'center' }}>
                  <Icon size={17} />
                </span>
                <div>
                  <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: '#0b1220' }}>{item.name}</h2>
                  <div style={{ fontSize: 11.5, color: '#64748b' }}>{item.badge || item.cadence}</div>
                </div>
              </div>
              {paidComingSoon && (
                <span style={{ padding: '2px 8px', borderRadius: 999, background: '#fffbeb', border: '1px solid #fde68a', color: '#b45309', fontSize: 10, fontWeight: 800 }}>COMING SOON</span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span style={{ fontSize: 28, fontWeight: 900, color: '#0b1220' }}>{formatPlanPrice(finalAmount, country)}</span>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#047857' }}>~{formatPlanPrice(perScrapeLabel, country)} / scrape</span>
            </div>
            <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {(item.points || []).map((pt) => (
                <li key={pt} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12.5, color: '#334155' }}>
                  <Check size={14} color="#059669" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={paidComingSoon}
              onClick={() => !paidComingSoon && handlePaidCheckout(item.id)}
              style={{ marginTop: 6, padding: '10px 14px', borderRadius: 10, border: paidComingSoon ? '1px solid #cbd5e1' : 'none', background: paidComingSoon ? '#f1f5f9' : '#0b1220', color: paidComingSoon ? '#64748b' : '#ffffff', fontSize: 12.5, fontWeight: 800, cursor: paidComingSoon ? 'default' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            >
              <span>{paidComingSoon ? 'Coming Soon' : `Get ${item.name}`}</span>
              {!paidComingSoon && <ArrowRight size={14} />}
            </button>
          </article>
        );
      })}
    </div>
  );

  return (
    <SingleScreenShell
      title="Pricing & Plans"
      badge="Per Scrape · Never Per Lead"
      subtitle="Client + Master included"
      headerRight={headerRight}
    >
      <SeoHead
        title="Per-Scrape & Hourly Pricing — Never Per Lead | Scraper.co.in"
        description="We charge per scrape, never per lead. Client and Master included."
        path="/pricing"
      />
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
        {(isOnboarding || isUpgrade || (offer.enabled && offer.headline) || activePromoForCc) && (
          <div style={{ padding: '8px 14px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 12.5, fontWeight: 750, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Tag size={14} />
              {isUpgrade
                ? 'Your free scrapes (5 Client + 1 Master) are used — upgrade or apply a promo code below.'
                : isOnboarding
                  ? 'Step 2 of 2: Start Free (5 Client + 1 Master) or pick any Paid Plan below.'
                  : (activePromoForCc ? `Promo ${activePromoForCc.code} active (${discountPct}% off): ${activePromoForCc.headline}` : offer.headline)}
            </span>
            <form onSubmit={applyPromoCode} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input value={promoCodeInput} onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())} placeholder={offer.couponCode || 'PROMO CODE'} style={{ width: 110, height: 26, padding: '0 8px', borderRadius: 6, border: '1px solid #d97706', background: '#ffffff', fontSize: 11, fontFamily: 'monospace', fontWeight: 800 }} />
              <button type="submit" style={{ height: 26, padding: '0 10px', borderRadius: 6, border: 'none', background: '#0b1220', color: '#ffffff', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}>Apply</button>
            </form>
          </div>
        )}
        {checkoutError && (
          <div style={{ padding: '8px 14px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5, fontWeight: 700 }}>
            {checkoutError}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, flexShrink: 0, maxWidth: '100%' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: 4, borderRadius: 11, background: '#ffffff', border: '1px solid #e2e8f0', maxWidth: '100%', boxSizing: 'border-box' }}>
            {[
              { id: 'subscriptions', label: 'Monthly Plans', icon: Server },
              { id: 'passes', label: 'Time Passes (1h / 5h / 1w)', icon: Clock },
              { id: 'scrapes', label: 'Pay-Per-Scrape Packs', icon: Coins },
              { id: 'api', label: 'Developer API Plans', icon: Code2 },
              { id: 'proof', label: 'Real City Cost Proof', icon: MapPin }
            ].map((tab) => {
              const Icon = tab.icon;
              const active = billingMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBillingMode(tab.id)}
                  style={{
                    height: 30,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: 'none',
                    background: active ? '#0b1220' : 'transparent',
                    color: active ? '#ffffff' : '#475569',
                    fontSize: 12,
                    fontWeight: 750,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    cursor: 'pointer'
                  }}
                >
                  <Icon size={13} /> {tab.label}
                </button>
              );
            })}
          </div>
          <span style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>
            Currency: <strong>{pricing.currency}</strong> · 1 Scrape = full city territory
          </span>
        </div>

        <div style={{ flex: 1, minHeight: 0, minWidth: 0, overflowY: 'auto', overflowX: 'hidden', paddingRight: 2 }}>
          {billingMode === 'passes' && renderScrapeCards(timePasses, 'passes')}
          {billingMode === 'scrapes' && renderScrapeCards(scrapePacks, 'scrapes')}
          {billingMode === 'api' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ padding: '12px 16px', borderRadius: 14, background: '#ffffff', border: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                  <strong style={{ fontSize: 13.5, color: '#0b1220' }}>Scraper.co.in Developer API v1 — Per-Scrape Metering</strong>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 2, wordBreak: 'break-word' }}>
                    Call <code>POST /api/v1/search</code> (Client Cities) or <code>POST /api/v1/master/search</code> (Districts/Counties/States) · 1 Credit = full territory with unlimited contacts inside.
                  </div>
                </div>
                <button type="button" onClick={() => navigate('/api-docs')} style={{ height: 34, padding: '0 13px', borderRadius: 9, border: '1px solid #0b1220', background: '#0b1220', color: '#ffffff', fontSize: 12, fontWeight: 750, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Code2 size={14} color="#fbbf24" /> Open API Docs &amp; Playground
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 245px), 1fr))', gap: 14 }}>
                {apiPlans.map((ap) => {
                  const rawAmt = Number(ap.prices?.[country] ?? ap.prices?.US ?? 0);
                  const amt = rawAmt > 0 && discountPct > 0 ? Math.max(1, Math.round(rawAmt * (1 - discountPct / 100))) : rawAmt;
                  return (
                    <article key={ap.id} style={{ background: '#ffffff', border: ap.popular ? '2px solid #d97706' : '1px solid #e2e8f0', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 9 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: paidComingSoon ? '#fffbeb' : (ap.popular ? '#d97706' : '#f1f5f9'), color: paidComingSoon ? '#b45309' : (ap.popular ? '#ffffff' : '#334155'), border: paidComingSoon ? '1px solid #fde68a' : 'none' }}>{paidComingSoon ? 'COMING SOON' : ap.badge}</span>
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#0284c7' }}>{ap.rateLimitPerMin}/min · {ap.concurrentJobs} jobs</span>
                      </div>
                      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 850, color: '#0b1220' }}>{ap.name}</h2>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                        <span style={{ fontSize: 28, fontWeight: 900, color: '#0b1220' }}>{formatPlanPrice(amt, country)}</span>
                        <span style={{ fontSize: 12, color: '#64748b' }}>{ap.cadence}</span>
                      </div>
                      <div style={{ fontSize: 12, fontWeight: 750, color: '#047857' }}>{ap.scrapesLabel || `${ap.scrapes} API Scrapes / mo`}</div>
                      <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
                        {(ap.points || ['Full Client + Master REST & SSE endpoints', 'Unlimited leads inside each scrape']).map((pt) => (
                          <li key={pt} style={{ display: 'flex', gap: 6, fontSize: 12, color: '#334155' }}>
                            <Check size={14} color="#059669" style={{ flexShrink: 0, marginTop: 2 }} /> <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                      <button type="button" disabled={paidComingSoon || checkoutPlanId === ap.id} onClick={() => !paidComingSoon && handlePaidCheckout(ap.id)} style={{ marginTop: 8, padding: '10px 14px', borderRadius: 10, border: paidComingSoon ? '1px solid #cbd5e1' : 'none', background: paidComingSoon ? '#f1f5f9' : (ap.popular ? '#d97706' : '#0b1220'), color: paidComingSoon ? '#64748b' : '#ffffff', fontSize: 12.5, fontWeight: 800, cursor: paidComingSoon ? 'default' : 'pointer' }}>
                        {paidComingSoon ? 'Coming Soon' : `Get ${ap.name}`}
                      </button>
                    </article>
                  );
                })}
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0b1220', marginTop: 4 }}>Pay-As-You-Go API Scrape Credit Packs</div>
              {renderScrapeCards(API_CREDIT_PACKS, 'scrapes')}
            </div>
          )}
          {billingMode === 'subscriptions' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 235px), 1fr))', gap: 14 }}>
              {adminPlans.map((plan) => {
                const styleMeta = PLAN_STYLE[plan.id] || PLAN_STYLE.pro;
                const Icon = styleMeta.icon;
                const rawMonthly = plan.prices && plan.prices[country] !== undefined ? Number(plan.prices[country]) : (plan.priceKey ? Number(pricing[plan.priceKey] || 0) : 0);
                const isMonthly = rawMonthly > 0 && String(plan.cadence || '').includes('month');
                const rawAmount = isMonthly && annualBilling ? Math.round(rawMonthly * 0.8) : rawMonthly;
                const finalAmount = rawAmount > 0 && discountPct > 0 ? Math.max(1, Math.round(rawAmount * (1 - discountPct / 100))) : rawAmount;
                const lanes = Number(plan.extensionPolicy?.maxLanes || 4);
                const isFree = plan.id === 'starter' || finalAmount === 0;
                return (
                  <article key={plan.id} style={{ background: isFree ? '#f0fdf4' : '#ffffff', border: isFree ? '2px solid #10b981' : (plan.popular ? '2px solid #d97706' : '1px solid #e2e8f0'), borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ width: 34, height: 34, borderRadius: 10, background: `${styleMeta.color}16`, color: styleMeta.color, display: 'grid', placeItems: 'center' }}>
                          <Icon size={17} />
                        </span>
                        <div>
                          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0b1220' }}>{plan.name}</h2>
                          <div style={{ fontSize: 11, color: '#64748b' }}>{plan.scrapesLabel || plan.blurb}</div>
                        </div>
                      </div>
                      {paidComingSoon && !isFree ? (
                        <span style={{ padding: '2px 8px', borderRadius: 999, background: '#fffbeb', border: '1px solid #fde68a', color: '#b45309', fontSize: 10, fontWeight: 800 }}>COMING SOON</span>
                      ) : plan.popular && !isFree && (
                        <span style={{ padding: '2px 8px', borderRadius: 999, background: '#d97706', color: '#ffffff', fontSize: 10, fontWeight: 800 }}>POPULAR</span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                      <span style={{ fontSize: 28, fontWeight: 900, color: '#0b1220' }}>
                        {finalAmount === 0 ? 'Free' : formatPlanPrice(finalAmount, country)}
                      </span>
                      <span style={{ fontSize: 11.5, color: '#64748b' }}>{plan.cadence}</span>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 8px', borderRadius: 7, background: (plan.noExtensionRequired || plan.id === 'premium_server') ? '#fffbeb' : '#ecfdf5', color: (plan.noExtensionRequired || plan.id === 'premium_server') ? '#b45309' : '#047857', fontSize: 11, fontWeight: 750, width: 'fit-content' }}>
                      {(plan.noExtensionRequired || plan.id === 'premium_server') ? <><Server size={12} /> Dedicated Server RAM</> : <><Cpu size={12} /> Up to {lanes} RAM Lanes</>}
                    </div>
                    <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {(plan.points || []).map((pt) => (
                        <li key={pt} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12, color: '#334155', lineHeight: 1.4 }}>
                          <Check size={14} color="#059669" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      disabled={(finalAmount === 0 && activatingTrial) || (!isFree && (paidComingSoon || checkoutPlanId === plan.id))}
                      onClick={() => {
                        if (finalAmount === 0) handleStartFreeTrial();
                        else if (!paidComingSoon) handlePaidCheckout(plan.id);
                      }}
                      style={{ marginTop: 6, padding: '10px 14px', borderRadius: 10, border: (!isFree && paidComingSoon) ? '1px solid #cbd5e1' : 'none', background: (!isFree && paidComingSoon) ? '#f1f5f9' : (plan.popular ? '#d97706' : '#0b1220'), color: (!isFree && paidComingSoon) ? '#64748b' : '#ffffff', fontSize: 12.5, fontWeight: 800, cursor: (!isFree && paidComingSoon) ? 'default' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                    >
                      <span>{finalAmount === 0 ? (activatingTrial ? 'Activating...' : 'Start Free (5 Client + 1 Master)') : (paidComingSoon ? 'Coming Soon · Opening Shortly' : (checkoutPlanId === plan.id ? 'Opening Checkout...' : `Pay via ${country === 'IN' ? 'Razorpay' : 'Stripe'}`))}</span>
                      {(finalAmount === 0 || !paidComingSoon) && <ArrowRight size={14} />}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
          {billingMode === 'proof' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 14 }}>
              {CITY_SCRAPE_PROOFS.map((proof) => (
                <div key={proof.city} style={{ padding: 18, borderRadius: 16, background: '#ffffff', border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 14.5, color: '#0b1220' }}>
                      <MapPin size={15} color="#059669" /> {proof.query} in {proof.city}
                    </span>
                    <span style={{ padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857', fontSize: 11, fontWeight: 800 }}>
                      {proof.estimatedCount} leads
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div style={{ padding: 12, borderRadius: 10, background: '#ecfdf5', border: '1px solid #a7f3d0' }}>
                      <div style={{ fontSize: 10.5, fontWeight: 800, color: '#047857' }}>LOCINTEL (1 SCRAPE)</div>
                      <div style={{ fontSize: 20, fontWeight: 900, color: '#0b1220', marginTop: 2 }}>{proof.ourCost[country] || proof.ourCost.US}</div>
                    </div>
                    <div style={{ padding: 12, borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca' }}>
                      <div style={{ fontSize: 10.5, fontWeight: 800, color: '#b91c1c' }}>OUTSCRAPER / APOLLO</div>
                      <div style={{ fontSize: 20, fontWeight: 900, color: '#64748b', textDecoration: 'line-through', marginTop: 2 }}>{proof.competitorCost[country] || proof.competitorCost.US}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </SingleScreenShell>
  );
}
