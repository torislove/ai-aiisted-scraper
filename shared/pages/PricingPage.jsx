import React from 'react';
import { motion } from 'framer-motion';
import { Check, Sparkles, Zap, Globe2, Rocket, Building2 } from 'lucide-react';
import { usePricingCountry } from '../hooks/usePricingCountry';
import { formatPlanPrice } from '../data/pricingModels';
import SeoHead from '../seo/SeoHead';

const MARKET_NAMES = { IN: 'India', US: 'United States', GB: 'United Kingdom', AU: 'Australia', AE: 'UAE' };
const MARKET_FLAGS = { IN: '🇮🇳', US: '🇺🇸', GB: '🇬🇧', AU: '🇦🇺', AE: '🇦🇪' };

const PLANS = [
  { id: 'starter', name: 'Starter', priceKey: null, cadence: '15 days free', blurb: 'Try both workflows', icon: Zap, color: '#0ea5e9', points: ['5 Client searches', '2 bounded Master samples', 'No automatic refill'] },
  { id: 'hourly', name: 'Hourly', priceKey: 'hourly', cadence: 'one-hour pass', blurb: 'Occasional local research', icon: Globe2, color: '#8b5cf6', points: ['One-hour Client pass', 'Search and result caps apply', 'Activation required'] },
  { id: 'pro', name: 'Pro', priceKey: 'proMonthly', cadence: '/ month', blurb: 'Repeat local-area research', icon: Rocket, color: '#d97706', points: ['Client workspace', 'Bounded monthly allowance', 'No paid Master execution'] },
  { id: 'enterprise', name: 'Enterprise', priceKey: 'enterpriseMonthly', cadence: '/ month', blurb: 'District and state scale', icon: Building2, color: '#0f172a', points: ['Client + Master', 'Territory and concurrency limits', 'Custom requirements'] }
];

const cardVariants = {
  hidden: { opacity: 0, y: 24 },
  visible: (i) => ({ opacity: 1, y: 0, transition: { delay: i * 0.1, duration: 0.45, ease: 'easeOut' } })
};

export default function PricingPage() {
  const pricingState = usePricingCountry('IN');
  const { country, setCountry, pricing, markets } = pricingState;

  return (
    <div className="lv-landing-dark" style={{ minHeight: '100dvh', padding: '96px 20px 48px' }}>
      <SeoHead
        title="Pricing for five markets | Scraper.co.in"
        description="Starter, Hourly, Pro and Enterprise access for India, the US, the UK, Australia and the UAE. Request paid plans; payment is not enabled yet."
        path="/pricing"
      />
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          style={{ textAlign: 'center', marginBottom: 48 }}
        >
          <span className="lv-eyebrow" style={{ marginBottom: 12, display: 'inline-block' }}>
            <Sparkles size={12} style={{ marginRight: 6 }} /> Pricing
          </span>
          <h1 className="lv-title" style={{ fontSize: 'clamp(32px, 5vw, 52px)', marginBottom: 12 }}>
            Simple access for five markets.
          </h1>
          <p className="lv-sub" style={{ maxWidth: 640, margin: '0 auto' }}>
            Local currency prices for India, the United States, the United Kingdom, Australia and the UAE.
            Payment is not enabled yet; requesting a paid plan does not activate it.
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.2, duration: 0.5 }}
          style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginBottom: 40 }}
        >
          {markets.map((code) => (
            <motion.button
              key={code}
              type="button"
              onClick={() => setCountry(code)}
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.97 }}
              style={{
                padding: '10px 18px',
                borderRadius: 999,
                border: country === code ? '2px solid #d97706' : '1px solid #cbd5e1',
                background: country === code ? 'linear-gradient(135deg, #0f172a, #1e293b)' : '#ffffff',
                color: country === code ? '#ffffff' : '#0f172a',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: country === code ? '0 8px 24px -8px rgba(15,23,42,0.35)' : '0 2px 8px -4px rgba(0,0,0,0.08)',
                display: 'flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <span style={{ fontSize: 18 }}>{MARKET_FLAGS[code]}</span>
              {MARKET_NAMES[code]}
            </motion.button>
          ))}
        </motion.div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 24 }}>
          {PLANS.map((plan, i) => {
            const amount = plan.priceKey ? pricing[plan.priceKey] : 0;
            const Icon = plan.icon;
            const isPopular = plan.id === 'pro';
            return (
              <motion.article
                key={plan.id}
                custom={i}
                initial="hidden"
                animate="visible"
                variants={cardVariants}
                whileHover={{ y: -8, boxShadow: '0 24px 48px -12px rgba(0,0,0,0.18)' }}
                style={{
                  background: '#ffffff',
                  border: isPopular ? `2px solid ${plan.color}` : '1px solid #e2e8f0',
                  borderRadius: 24,
                  padding: 28,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                  position: 'relative',
                  overflow: 'hidden',
                  boxShadow: '0 4px 16px -8px rgba(0,0,0,0.08)'
                }}
              >
                {isPopular && (
                  <span style={{
                    position: 'absolute',
                    top: 16,
                    right: 16,
                    padding: '4px 12px',
                    borderRadius: 999,
                    background: plan.color,
                    color: '#ffffff',
                    fontSize: 11,
                    fontWeight: 800,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase'
                  }}>
                    Recommended
                  </span>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    background: `${plan.color}18`,
                    display: 'grid',
                    placeItems: 'center',
                    color: plan.color
                  }}>
                    <Icon size={24} />
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#94a3b8' }}>
                      {plan.blurb}
                    </div>
                    <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>{plan.name}</h2>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <strong style={{ fontSize: 38, fontWeight: 800, color: '#0f172a' }}>
                    {plan.priceKey ? formatPlanPrice(amount, country) : 'Free'}
                  </strong>
                  <span style={{ color: '#64748b', fontSize: 15 }}>{plan.cadence}</span>
                </div>

                <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 10 }}>
                  {plan.points.map((point) => (
                    <li key={point} style={{ display: 'flex', gap: 10, alignItems: 'center', color: '#334155', fontSize: 14 }}>
                      <span style={{ width: 20, height: 20, borderRadius: 6, background: `${plan.color}18`, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                        <Check size={13} color={plan.color} />
                      </span>
                      {point}
                    </li>
                  ))}
                </ul>

                <motion.a
                  href={`/signup?plan=${plan.id}&country=${country}`}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  style={{
                    marginTop: 'auto',
                    display: 'inline-flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    minHeight: 46,
                    borderRadius: 12,
                    background: isPopular ? `linear-gradient(135deg, ${plan.color}, #f59e0b)` : plan.color,
                    color: '#ffffff',
                    fontWeight: 800,
                    fontSize: 15,
                    textDecoration: 'none',
                    boxShadow: `0 4px 12px -4px ${plan.color}66`
                  }}
                >
                  {plan.id === 'starter' ? 'Start free' : 'Request this plan'}
                </motion.a>
              </motion.article>
            );
          })}
        </div>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6, duration: 0.5 }}
          style={{ marginTop: 32, textAlign: 'center', color: '#64748b', fontSize: 14, maxWidth: 700, margin: '32px auto 0' }}
        >
          Starter includes 15 days free, 5 Client searches and 2 bounded Master samples. No card is required.
          Paid access is activated by the administrator until checkout is enabled.
        </motion.p>
      </div>
    </div>
  );
}
