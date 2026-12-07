/**
 * shared/landing/LegalFooter.jsx
 * Visible, clean responsive legal & contact footer mounted across Client and Master landing pages.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Mail, Globe2 } from 'lucide-react';
import { OPERATOR_DETAILS, LEGAL_VERSION } from '../data/legal/termsData';

const PRODUCT_LINKS = [
  { to: '/command', label: 'Lead Cockpit' },
  { to: '/pricing', label: 'Pricing & Plans' },
  { to: '/why-us', label: 'Why Scraper' },
  { to: '/api-docs', label: 'Developer API' },
  { to: '/extensions', label: 'Browser Accelerator' },
  { to: '/directory', label: '5-Country Directory' }
];

const LEGAL_LINKS = [
  { to: '/terms', label: 'Terms of Service' },
  { to: '/privacy', label: 'Privacy Policy' },
  { to: '/acceptable-use', label: 'Acceptable Use & Anti-Spam' },
  { to: '/dpa', label: 'Data Processing Addendum (DPA)' },
  { to: '/refund-policy', label: 'Refund & Cancellation Policy' },
  { to: '/opt-out', label: 'Opt-Out, Delisting & DMCA' }
];

export default function LegalFooter({ isMaster = false }) {
  const year = new Date().getFullYear();

  return (
    <footer
      aria-label="Site legal and contact footer"
      style={{
        width: '100%',
        background: '#ffffff',
        borderTop: '1px solid #e2e8f0',
        padding: '28px 20px calc(76px + env(safe-area-inset-bottom, 0px))',
        color: '#475569',
        fontFamily: 'Inter, system-ui, sans-serif'
      }}
    >
      <div style={{ maxWidth: 1120, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 20 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 15, fontWeight: 900, color: '#0b1220', letterSpacing: '-0.02em' }}>
              <ShieldCheck size={16} color="#059669" />
              <span>{isMaster ? 'Scraper Master' : 'Scraper'}</span>
            </div>
            <p style={{ margin: 0, fontSize: 12.2, lineHeight: 1.6, color: '#475569' }}>
              Made in India · Automated public commercial-data indexing utility for India, US, UK, Australia &amp; UAE.
              Scraper operates strictly as a neutral Data Processor on logged-out public web records; users act as sole Data Controllers / Fiduciaries.
            </p>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: '#047857' }}>
              <Globe2 size={12} /> India DPDP · IT Act · US CFAA · UK GDPR · AU APPs · UAE PDPL
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#0f172a', marginBottom: 10 }}>
              Platform
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {PRODUCT_LINKS.map((item) => (
                <Link key={item.to} to={item.to} style={{ fontSize: 12.5, fontWeight: 600, color: '#475569', textDecoration: 'none' }}>
                  {item.label}
                </Link>
              ))}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#0f172a', marginBottom: 10 }}>
              Legal &amp; Compliance
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {LEGAL_LINKS.map((item) => (
                <Link key={item.to} to={item.to} style={{ fontSize: 12.5, fontWeight: 600, color: '#475569', textDecoration: 'none' }}>
                  {item.label}
                </Link>
              ))}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#0f172a', marginBottom: 10 }}>
              Contact &amp; Grievance Desk
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12.3 }}>
              <Link to="/contact" style={{ fontSize: 12.5, fontWeight: 750, color: '#047857', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Mail size={13} /> Contact Us &amp; Grievance Officer
              </Link>
              <a href={`mailto:${OPERATOR_DETAILS.supportEmail}`} style={{ color: '#475569', textDecoration: 'none' }}>
                Support: <strong>{OPERATOR_DETAILS.supportEmail}</strong>
              </a>
              <a href={`mailto:${OPERATOR_DETAILS.billingEmail}`} style={{ color: '#475569', textDecoration: 'none' }}>
                Billing: <strong>{OPERATOR_DETAILS.billingEmail}</strong>
              </a>
              <a href={`mailto:${OPERATOR_DETAILS.privacyEmail}`} style={{ color: '#475569', textDecoration: 'none' }}>
                Opt-Out / Privacy: <strong>{OPERATOR_DETAILS.privacyEmail}</strong>
              </a>
              <a href={`mailto:${OPERATOR_DETAILS.dmcaEmail}`} style={{ color: '#475569', textDecoration: 'none' }}>
                DMCA / Legal: <strong>{OPERATOR_DETAILS.dmcaEmail}</strong>
              </a>
              <span style={{ fontSize: 11, color: '#64748b' }}>
                {OPERATOR_DETAILS.jurisdictionCity} · 48h Delisting SLA
              </span>
            </div>
          </div>
        </div>

        <div style={{ paddingTop: 14, borderTop: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 11.5, color: '#64748b' }}>
          <span>© {year} {OPERATOR_DETAILS.operatorName}. All rights reserved. Public commercial data only.</span>
          <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 12 }}>
            <Link to="/terms" style={{ color: '#475569', textDecoration: 'none', fontWeight: 600 }}>Terms</Link>
            <Link to="/privacy" style={{ color: '#475569', textDecoration: 'none', fontWeight: 600 }}>Privacy</Link>
            <Link to="/acceptable-use" style={{ color: '#475569', textDecoration: 'none', fontWeight: 600 }}>Anti-Spam</Link>
            <Link to="/refund-policy" style={{ color: '#475569', textDecoration: 'none', fontWeight: 600 }}>Refunds</Link>
            <Link to="/opt-out" style={{ color: '#475569', textDecoration: 'none', fontWeight: 600 }}>Opt-Out</Link>
            <Link to="/contact" style={{ color: '#475569', textDecoration: 'none', fontWeight: 600 }}>Contact</Link>
            <span>v{LEGAL_VERSION}</span>
          </span>
        </div>
      </div>
    </footer>
  );
}
