import React from 'react';
import {
  ArrowRight, Check, CheckCircle2, FileSpreadsheet, Globe2, Laptop, LockKeyhole,
  PhoneCall, Search, Server, ShieldCheck, Sparkles, Users
} from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';
import BrowserExtensionStatus from './BrowserExtensionStatus';
import PricingSection from './PricingSection';
import WhiteVisualStories from './WhiteVisualStories';

const STATS = [
  { value: 'IN+', suffix: '4 markets', label: 'Made in India · IN, US, GB, AU, AE' },
  { value: '~80', suffix: ' MB', label: 'Zero-Chromium RAM (40x lighter)' },
  { value: '1', suffix: ' credit', label: 'Full city sweep + free resumes' },
  { value: 'API', suffix: ' + CSV', label: 'REST/SSE API v1, Sheets & vCard' }
];

const PILLARS = [
  {
    icon: PhoneCall,
    title: 'Multi-engine verified contacts',
    body: 'Direct mobiles, STD landlines, verified WhatsApp links, emails, and socials cross-checked cleanly — with cross-sector domain purity gates.'
  },
  {
    icon: Globe2,
    title: 'Made in India · Zone & Village Scale',
    body: 'Splits Cities & Districts into HQ Wards, Towns, Mandals & Villages across India plus US, UK, AU & UAE with zero skipped zones.'
  },
  {
    icon: FileSpreadsheet,
    title: 'Developer API v1 + Sheet Ready',
    body: 'REST & SSE Developer API (/api/v1/search, /api/v1/master/search), CRM webhooks, vCard, CSV & interactive Sheet Viewer.'
  }
];

const STEPS = [
  {
    n: '01',
    title: 'Describe the opportunity',
    body: 'Type a category and a market. No filters, no setup, no training.'
  },
  {
    n: '02',
    title: 'Open the cockpit',
    body: 'Review verified contacts, enrich the shortlist, and keep only what is callable.'
  },
  {
    n: '03',
    title: 'Export and call',
    body: 'Save the list, export it, and start conversations the same day.'
  }
];

const EDITIONS = [
  {
    key: 'client',
    icon: Laptop,
    tag: 'Client',
    title: 'City Cockpit',
    body: 'For sales teams, agencies and clinics working one market at a time.',
    points: ['One city, locality-level completeness', 'Direct mobiles, landlines and socials', 'Lead folders, CSV and vCard exports']
  },
  {
    key: 'master',
    icon: Server,
    tag: 'Master',
    title: 'Territory Fleet',
    body: 'For territory operators and multi-city teams running district or state scale.',
    points: ['Many cities, districts and states', 'Parallel bulk runs with saved folders', 'Role-aware access for your whole team']
  }
];

const CONTROLS = [
  {
    icon: ShieldCheck,
    title: 'Admin-governed coverage',
    body: 'Markets are enabled and governed from a private admin console, not exposed to every workspace.'
  },
  {
    icon: LockKeyhole,
    title: 'Security by default',
    body: 'Signed sessions, rate-limited authentication, encrypted transport, and a zero-knowledge deployment path.'
  },
  {
    icon: Users,
    title: 'Built for teams',
    body: 'Shared folders, role-aware access, and exports that survive hand-offs between research and sales.'
  }
];

export default function LandingValueSections({
  country = 'IN',
  onOpenClient,
  onOpenMaster,
  onSignIn,
  freeTrialDays = 7
}) {
  return (
    <div className="lv-wrap">
      <div className="lv-inner">
        <section className="lv-section" id="coverage">
          <span className="lv-eyebrow"><Sparkles size={12} /> Coverage</span>
          <h2 className="lv-title">Public business intelligence, without the noise.</h2>
          <p className="lv-sub">
            Scraper.co.in turns a single search into a verified list of businesses you can actually reach —
            across the five markets that matter to your pipeline.
          </p>

          <div className="lv-stats">
            {STATS.map((stat) => (
              <div className="lv-stat" key={stat.label}>
                <div className="lv-stat__value">
                  {stat.value}<span>{stat.suffix}</span>
                </div>
                <div className="lv-stat__label">{stat.label}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="lv-section" id="why">
          <span className="lv-eyebrow"><Search size={12} /> Why teams switch</span>
          <h2 className="lv-title">A shorter path from search to a signed deal.</h2>

          <div className="lv-grid">
            {PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <article className="lv-card" key={pillar.title}>
                  <span className="lv-icon"><Icon size={17} /></span>
                  <h3>{pillar.title}</h3>
                  <p>{pillar.body}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section className="lv-section" id="how-it-works">
          <span className="lv-eyebrow"><CheckCircle2 size={12} /> How it works</span>
          <h2 className="lv-title">Three steps. No training required.</h2>

          <div className="lv-steps">
            {STEPS.map((step) => (
              <article className="lv-step" key={step.n}>
                <span className="lv-step__num">{step.n}</span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lv-section" id="editions">
          <span className="lv-eyebrow"><Users size={12} /> Client vs Master</span>
          <h2 className="lv-title">Two workspaces. One account.</h2>
          <p className="lv-sub">
            The Client edition is a single-city cockpit. The Master edition is a district and state fleet.
            They share the same login, session and lead vault — switch whenever your market grows.
          </p>

          <div className="lv-editions">
            {EDITIONS.map((edition) => {
              const Icon = edition.icon;
              return (
                <article className={`lv-edition lv-edition--${edition.key}`} key={edition.key}>
                  <div className="lv-edition__head">
                    <span className="lv-edition__icon"><Icon size={18} /></span>
                    <span className="lv-edition__tag">{edition.tag}</span>
                  </div>
                  <h3>{edition.title}</h3>
                  <p>{edition.body}</p>
                  <ul className="lv-edition__list">
                    {edition.points.map((point) => (
                      <li key={point}><Check size={13} /> {point}</li>
                    ))}
                  </ul>
                  <LiquidButton
                    variant={edition.key === 'master' ? 'obsidian' : 'gold'}
                    size="md"
                    icon={ArrowRight}
                    onClick={edition.key === 'master' ? onOpenMaster : onOpenClient}
                  >
                    Open {edition.title}
                  </LiquidButton>
                </article>
              );
            })}
          </div>

          <p className="lv-editions__note">
            <CheckCircle2 size={13} /> Same credentials everywhere · switch editions from the landing bar, the cockpit header, or your account menu.
          </p>
        </section>

        <WhiteVisualStories country={country} onOpenClient={onOpenClient} onOpenMaster={onOpenMaster} />

        <BrowserExtensionStatus />

        <PricingSection />

        <section className="lv-section" id="enterprise">
          <span className="lv-eyebrow"><ShieldCheck size={12} /> Enterprise</span>
          <h2 className="lv-title">Governance is part of the product.</h2>
          <p className="lv-sub">
            The controls your security review asks for are already in the architecture — not bolted on later.
          </p>

          <div className="lv-grid">
            {CONTROLS.map((control) => {
              const Icon = control.icon;
              return (
                <article className="lv-card" key={control.title}>
                  <span className="lv-icon"><Icon size={17} /></span>
                  <h3>{control.title}</h3>
                  <p>{control.body}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section className="lv-cta" id="start">
          <h2>Your next customer is already public.</h2>
          <p>
            Start with {freeTrialDays} days of launch access. Search a market, review the contacts,
            and export before the trial ends.
          </p>
          <div className="lv-cta__actions">
            <LiquidButton variant="gold" size="lg" icon={ArrowRight} onClick={onOpenClient}>
              Open Client cockpit
            </LiquidButton>
            <LiquidButton variant="obsidian" size="lg" icon={ArrowRight} onClick={onOpenMaster}>
              Open Master fleet
            </LiquidButton>
            <LiquidButton variant="outline" size="lg" onClick={() => onSignIn?.('client')}>
              Sign in
            </LiquidButton>
          </div>
          <div className="lv-cta__note">No credit card required · Cancel anytime</div>
        </section>

        <footer className="lv-foot">
          <span>© {new Date().getFullYear()} Scraper.co.in — public commercial data only.</span>
          <span>
            <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a> · <a href="/#coverage">Coverage</a>
          </span>
        </footer>
      </div>
    </div>
  );
}
