/**
 * shared/pages/ContactPage.jsx
 * Dedicated Contact Us, Billing Support, Compliance & India Grievance Officer page.
 */

import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Mail, ShieldCheck, Scale, Clock, MapPin, Send, CreditCard, Trash2 } from 'lucide-react';
import SeoHead from '../seo/SeoHead';
import { OPERATOR_DETAILS, LEGAL_VERSION } from '../data/legal/termsData';

const DESK_CARDS = [
  {
    title: 'General & Technical Support',
    email: OPERATOR_DETAILS.supportEmail,
    desc: 'Workspace help, Client & Master sweeps, browser accelerator extension setup, and Developer API questions.',
    sla: OPERATOR_DETAILS.slaSupport,
    icon: Mail,
    bg: '#ecfdf5',
    color: '#047857'
  },
  {
    title: 'Billing, Invoices & Refunds',
    email: OPERATOR_DETAILS.billingEmail,
    desc: 'Razorpay UPI/INR payments, Stripe international cards, GST/VAT invoices, cancellations, and 7-day refund reviews.',
    sla: OPERATOR_DETAILS.slaSupport,
    icon: CreditCard,
    bg: '#eff6ff',
    color: '#0369a1'
  },
  {
    title: 'Privacy, Opt-Out & Grievance Officer',
    email: OPERATOR_DETAILS.privacyEmail,
    desc: 'India DPDP Act 2023 & IT Rules 2021 Grievance Officer, business listing delisting, UK/EU GDPR, CCPA, AU APPs, and UAE PDPL requests.',
    sla: OPERATOR_DETAILS.slaPrivacyDelist,
    icon: Trash2,
    bg: '#fffbeb',
    color: '#b45309'
  },
  {
    title: 'Legal Notices & DMCA Agent',
    email: OPERATOR_DETAILS.dmcaEmail,
    desc: 'Copyright takedowns (17 U.S.C. § 512 / Indian IT Act Sec. 79), abuse reports, and formal legal correspondence (legal@scraper.co.in).',
    sla: OPERATOR_DETAILS.slaPrivacyDelist,
    icon: Scale,
    bg: '#f1f5f9',
    color: '#0f172a'
  }
];

export default function ContactPage() {
  const navigate = useNavigate();
  const [topic, setTopic] = useState('support');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('IN');
  const [message, setMessage] = useState('');

  const targetEmailByTopic = {
    support: OPERATOR_DETAILS.supportEmail,
    billing: OPERATOR_DETAILS.billingEmail,
    privacy: OPERATOR_DETAILS.privacyEmail,
    dmca: OPERATOR_DETAILS.dmcaEmail,
    legal: OPERATOR_DETAILS.legalEmail
  };

  function handleDraftEmail(e) {
    e.preventDefault();
    const dest = targetEmailByTopic[topic] || OPERATOR_DETAILS.supportEmail;
    const subject = `[Scraper ${topic.toUpperCase()} · ${country}] Inquiry from ${name.trim() || 'User'}`;
    const body = [
      `Name: ${name.trim() || '-'}`,
      `Reply Email: ${email.trim() || '-'}`,
      `Market / Country: ${country}`,
      `Topic: ${topic}`,
      '',
      message.trim() || '(Please describe your request or delisting URL here.)'
    ].join('\n');
    window.location.href = `mailto:${dest}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  return (
    <div style={{ minHeight: '100dvh', background: '#f8fafc', color: '#0f172a', padding: '32px 16px 64px', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <SeoHead
        title="Contact Us, Billing Support & Grievance Officer | Scraper"
        description="Contact Scraper support, Razorpay/Stripe billing desk, India DPDP & IT Rules Grievance Officer, and 48-hour Opt-Out / DMCA takedown team across IN, US, GB, AU & AE."
        path="/contact"
      />

      <div style={{ maxWidth: 960, margin: '0 auto' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 18 }}>
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 10,
              padding: '7px 13px', fontSize: 12.5, fontWeight: 700, color: '#334155', cursor: 'pointer'
            }}
          >
            <ArrowLeft size={14} /> Back
          </button>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12, fontWeight: 700 }}>
            <Link to="/terms" style={{ color: '#475569', textDecoration: 'none' }}>Terms</Link>
            <Link to="/privacy" style={{ color: '#475569', textDecoration: 'none' }}>Privacy</Link>
            <Link to="/acceptable-use" style={{ color: '#475569', textDecoration: 'none' }}>Acceptable Use</Link>
            <Link to="/refund-policy" style={{ color: '#475569', textDecoration: 'none' }}>Refund Policy</Link>
            <Link to="/opt-out" style={{ color: '#475569', textDecoration: 'none' }}>Opt-Out &amp; DMCA</Link>
          </div>
        </div>

        <section style={{ background: '#ffffff', borderRadius: 20, border: '1px solid #e2e8f0', padding: 'clamp(22px, 4vw, 40px)', boxShadow: '0 10px 30px -18px rgba(15, 23, 42, 0.14)' }}>
          <div style={{ marginBottom: 24 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 800, color: '#047857', background: '#ecfdf5', padding: '4px 10px', borderRadius: 999 }}>
              <ShieldCheck size={13} /> Support · Billing · 5-Country Compliance &amp; Grievance Desk
            </span>
            <h1 style={{ margin: '10px 0 6px', fontSize: 'clamp(24px, 3vw, 34px)', fontWeight: 900, letterSpacing: '-0.025em', color: '#0b1220' }}>
              Contact Scraper
            </h1>
            <p style={{ margin: 0, fontSize: 14, color: '#475569', lineHeight: 1.6 }}>
              Reach our technical support, Razorpay/Stripe billing team, India Grievance Officer, or 48-hour Opt-Out &amp; DMCA compliance desk across India, US, UK, Australia, and UAE.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 28 }}>
            {DESK_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.title} style={{ padding: 18, borderRadius: 16, border: '1px solid #e2e8f0', background: '#ffffff', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ width: 38, height: 38, borderRadius: 10, background: card.bg, color: card.color, display: 'grid', placeItems: 'center' }}>
                    <Icon size={18} />
                  </div>
                  <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0f172a' }}>{card.title}</h2>
                  <p style={{ margin: 0, fontSize: 12.5, color: '#475569', lineHeight: 1.55, flex: 1 }}>{card.desc}</p>
                  <a href={`mailto:${card.email}`} style={{ fontSize: 13, fontWeight: 800, color: card.color, textDecoration: 'none', wordBreak: 'break-all' }}>
                    {card.email}
                  </a>
                  <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>Response SLA: {card.sla}</span>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 20, alignItems: 'start' }}>
            <form onSubmit={handleDraftEmail} style={{ padding: 20, borderRadius: 16, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0f172a' }}>Send a Direct Inquiry or Delisting Request</h2>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
                  Department
                  <select value={topic} onChange={(e) => setTopic(e.target.value)} style={{ height: 38, padding: '0 10px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 12.5 }}>
                    <option value="support">Technical Support</option>
                    <option value="billing">Billing &amp; Refunds</option>
                    <option value="privacy">Opt-Out / Privacy / Grievance</option>
                    <option value="dmca">DMCA / Takedown Notice</option>
                    <option value="legal">Legal &amp; Enterprise DPA</option>
                  </select>
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
                  Country / Market
                  <select value={country} onChange={(e) => setCountry(e.target.value)} style={{ height: 38, padding: '0 10px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 12.5 }}>
                    <option value="IN">India (IN)</option>
                    <option value="US">United States (US)</option>
                    <option value="GB">United Kingdom (GB)</option>
                    <option value="AU">Australia (AU)</option>
                    <option value="AE">United Arab Emirates (AE)</option>
                  </select>
                </label>
              </div>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name or organization" style={{ height: 38, padding: '0 12px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 13 }} />
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your reply email address" style={{ height: 38, padding: '0 12px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 13 }} />
              <textarea required rows={4} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Describe your question, order ID, or business listing URL to delist..." style={{ padding: 12, borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 13, resize: 'vertical' }} />
              <button type="submit" style={{ height: 40, borderRadius: 10, border: 'none', background: '#0f172a', color: '#ffffff', fontWeight: 800, fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7 }}>
                <Send size={14} /> Compose Email to {targetEmailByTopic[topic]}
              </button>
            </form>

            <div style={{ padding: 20, borderRadius: 16, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13, color: '#334155', lineHeight: 1.6 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0f172a' }}>Registered Operator &amp; Grievance Office</h2>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <MapPin size={16} color="#047857" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>{OPERATOR_DETAILS.operatorName}</strong>
                  <div>{OPERATOR_DETAILS.jurisdictionCity}</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Clock size={16} color="#047857" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Operating Hours</strong>
                  <div>{OPERATOR_DETAILS.supportHours}</div>
                </div>
              </div>
              <div style={{ padding: 12, borderRadius: 12, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 12.2 }}>
                <strong>India IT Rules 2021 &amp; DPDP Act 2023 Grievance Officer</strong>
                <div style={{ marginTop: 4 }}>
                  {OPERATOR_DETAILS.grievanceOfficer} · Direct Desk:{' '}
                  <a href={`mailto:${OPERATOR_DETAILS.legalEmail}`} style={{ color: '#047857', fontWeight: 700 }}>{OPERATOR_DETAILS.legalEmail}</a>{' '}
                  /{' '}
                  <a href={`mailto:${OPERATOR_DETAILS.privacyEmail}`} style={{ color: '#047857', fontWeight: 700 }}>{OPERATOR_DETAILS.privacyEmail}</a>.
                  Verified opt-out &amp; DMCA delisting requests are actioned within 48 hours.
                </div>
              </div>
              <div style={{ fontSize: 11.5, color: '#64748b' }}>
                Compliance Policy Version {LEGAL_VERSION} · Active Sovereign Markets: IN, US, GB, AU, AE.
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
