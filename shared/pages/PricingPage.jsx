import React from 'react';
import { Check, Sparkles } from 'lucide-react';
import { usePricingCountry } from '../hooks/usePricingCountry';
import { formatPlanPrice } from '../data/pricingModels';
import SeoHead from '../seo/SeoHead';

const MARKET_NAMES = { IN: 'India', US: 'United States', GB: 'United Kingdom', AU: 'Australia', AE: 'UAE' };
const PLANS = [
  { id: 'starter', name: 'Starter', priceKey: null, cadence: '15 days free', blurb: 'Try both workflows', points: ['5 Client searches', '2 bounded Master samples', 'No automatic refill'] },
  { id: 'hourly', name: 'Hourly', priceKey: 'hourly', cadence: 'one-hour pass', blurb: 'Occasional local research', points: ['One-hour Client pass', 'Search and result caps apply', 'Activation required'] },
  { id: 'pro', name: 'Pro', priceKey: 'proMonthly', cadence: '/ month', blurb: 'Repeat local-area research', points: ['Client workspace', 'Bounded monthly allowance', 'No paid Master execution'] },
  { id: 'enterprise', name: 'Enterprise', priceKey: 'enterpriseMonthly', cadence: '/ month', blurb: 'District and state scale', points: ['Client + Master', 'Territory and concurrency limits', 'Custom requirements'] }
];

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
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <span className="lv-eyebrow"><Sparkles size={12} /> Pricing</span>
        <h1 className="lv-title" style={{ marginTop: 12 }}>Simple access for five markets.</h1>
        <p className="lv-sub" style={{ maxWidth: 720 }}>
          Local currency prices for India, the United States, the United Kingdom, Australia and the UAE.
          Payment is not enabled yet; requesting a paid plan does not activate it.
        </p>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '24px 0 32px' }}>
          {markets.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setCountry(code)}
              style={{
                padding: '9px 14px',
                borderRadius: 999,
                border: country === code ? '1px solid #0f172a' : '1px solid #cbd5e1',
                background: country === code ? '#0f172a' : '#ffffff',
                color: country === code ? '#ffffff' : '#0f172a',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              {MARKET_NAMES[code]}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 16 }}>
          {PLANS.map((plan) => {
            const amount = plan.priceKey ? pricing[plan.priceKey] : 0;
            return (
              <article key={plan.id} style={{ background: '#ffffff', border: plan.id === 'pro' ? '2px solid #d97706' : '1px solid #e2e8f0', borderRadius: 18, padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#64748b' }}>{plan.blurb}</div>
                  <h2 style={{ margin: '8px 0 0', fontSize: 24 }}>{plan.name}</h2>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <strong style={{ fontSize: 32 }}>{plan.priceKey ? formatPlanPrice(amount, country) : 'Free'}</strong>
                  <span style={{ color: '#64748b' }}>{plan.cadence}</span>
                </div>
                <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 8 }}>
                  {plan.points.map((point) => (
                    <li key={point} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', color: '#334155', fontSize: 14 }}>
                      <Check size={15} style={{ flex: '0 0 auto', marginTop: 2, color: '#047857' }} /> {point}
                    </li>
                  ))}
                </ul>
                <a href={`/signup?plan=${plan.id}&country=${country}`} style={{ marginTop: 'auto', display: 'inline-flex', justifyContent: 'center', alignItems: 'center', minHeight: 42, borderRadius: 10, background: plan.id === 'pro' ? '#d97706' : '#0f172a', color: '#ffffff', fontWeight: 800, textDecoration: 'none' }}>
                  {plan.id === 'starter' ? 'Start free' : 'Request this plan'}
                </a>
              </article>
            );
          })}
        </div>

        <p style={{ marginTop: 24, color: '#64748b', fontSize: 13 }}>
          Starter includes 15 days free, 5 Client searches and 2 bounded Master samples. No card is required.
          Paid access is activated by the administrator until checkout is enabled.
        </p>
      </div>
    </div>
  );
}
