import React from 'react';
import { ArrowUpRight, BadgePercent, Mail, MessageCircle, Sparkles } from 'lucide-react';
import { FOUNDER, FOUNDER_EMAIL, FOUNDER_WHATSAPP } from '../data/founder';

/**
 * Simple, animated founder + 20% equity invitation on the public landing page.
 * The founder is Kadiyala Manoj only.
 */
export default function FounderEquitySection() {
  return (
    <section className="lv-founder" id="founder" aria-labelledby="lv-founder-title">
      <div className="lv-founder__card">
        <div className="lv-founder__aurora" aria-hidden="true" />
        <div className="lv-founder__portrait">
          <span className="lv-founder__orbit" aria-hidden="true" />
          <img src={FOUNDER.photo} alt={`${FOUNDER.name}, founder of Scraper.co.in`} loading="lazy" />
          <span className="lv-founder__role">Founder</span>
          <span className="lv-founder__equity">
            <b>{FOUNDER.equity}</b>
            <small>equity open</small>
          </span>
        </div>

        <div className="lv-founder__copy">
          <span className="lv-eyebrow"><Sparkles size={12} /> Founder &amp; investor</span>
          <h2 className="lv-founder__title" id="lv-founder-title">
            One founder. One clear offer.
            <span>{FOUNDER.equity} equity for the right investor.</span>
          </h2>
          <p className="lv-founder__lede">
            I am {FOUNDER.name}, the founder of Scraper.co.in. I am opening a direct{' '}
            <b>{FOUNDER.equity} equity allocation</b> to one strategic investor who wants to help
            scale verified business intelligence across {FOUNDER.markets} sovereign markets.
          </p>

          <div className="lv-founder__stats">
            <span><BadgePercent size={14} /> {FOUNDER.equity} equity</span>
            <span>{FOUNDER.markets} sovereign markets</span>
            <span>Direct founder access</span>
          </div>

          <div className="lv-founder__actions">
            <a className="lv-founder__btn lv-founder__btn--wa" href={FOUNDER_WHATSAPP} target="_blank" rel="noreferrer">
              <MessageCircle size={16} /> WhatsApp Kadiyala <ArrowUpRight size={14} />
            </a>
            <a className="lv-founder__btn lv-founder__btn--mail" href={FOUNDER_EMAIL}>
              <Mail size={16} /> Email the founder
            </a>
          </div>

          <p className="lv-founder__note">
            Equity is subject to due diligence, definitive agreements and applicable law.
          </p>
        </div>
      </div>
    </section>
  );
}
