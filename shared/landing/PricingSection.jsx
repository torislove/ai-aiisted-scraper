import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Check, Sparkles, Zap, Rocket, Building2 } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';
import { FlagSphere } from '../ui/FlagChip';

const PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    price: 'Free',
    cadence: '15 days',
    icon: Zap,
    tone: '#0ea5e9',
    points: ['5 Client searches', '2 Master samples', 'No card required']
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 'Local currency',
    cadence: 'per month',
    icon: Rocket,
    tone: '#d97706',
    points: ['Client workspace', 'Monthly allowance', 'Admin activation']
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    price: 'Custom',
    cadence: 'annual scope',
    icon: Building2,
    tone: '#0f172a',
    points: ['Client + Master', 'Territory limits', 'Dedicated support']
  }
];

const MARKET_CODES = ['IN', 'US', 'GB', 'AU', 'AE'];

export default function PricingSection() {
  return (
    <section className="lv-section" id="pricing">
      <motion.div
        initial={{ y: 14 }}
        whileInView={{ y: 0 }}
        viewport={{ once: true, amount: 0.1 }}
        transition={{ duration: 0.45 }}
      >
        <span className="lv-eyebrow"><Sparkles size={12} /> Pricing</span>
        <h2 className="lv-title">Start free. Scale when the pipeline does.</h2>
        <p className="lv-sub">
          Transparent local pricing for India, the US, the UK, Australia and the UAE.
          Paid plans are requested and approved by the administrator.
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16 }} aria-label="Supported markets">
          {MARKET_CODES.map((code) => <FlagSphere key={code} code={code} size={22} />)}
        </div>
      </motion.div>

      <div className="lv-grid" style={{ marginTop: 24 }}>
        {PLANS.map((plan, index) => {
          const Icon = plan.icon;
          return (
            <motion.article
              className="lv-card"
              key={plan.id}
              initial={{ y: 16 }}
              whileInView={{ y: 0 }}
              viewport={{ once: true, amount: 0.1 }}
              transition={{ duration: 0.4, delay: index * 0.08 }}
              whileHover={{ y: -5 }}
              style={{ borderTop: `3px solid ${plan.tone}` }}
            >
              <span className="lv-icon" style={{ color: plan.tone }}><Icon size={17} /></span>
              <h3>{plan.name}</h3>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, margin: '2px 0 8px' }}>
                <strong style={{ fontSize: 24 }}>{plan.price}</strong>
                <span style={{ fontSize: 12, opacity: 0.7 }}>{plan.cadence}</span>
              </div>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 7 }}>
                {plan.points.map((point) => (
                  <li key={point} style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 13 }}>
                    <Check size={13} style={{ color: plan.tone }} /> {point}
                  </li>
                ))}
              </ul>
            </motion.article>
          );
        })}
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 26 }}>
        <Link to="/pricing" style={{ textDecoration: 'none' }}>
          <LiquidButton variant="gold" size="lg" icon={ArrowRight}>
            Compare all plans
          </LiquidButton>
        </Link>
      </div>
    </section>
  );
}
