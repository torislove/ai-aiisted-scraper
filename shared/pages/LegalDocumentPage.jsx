/**
 * shared/pages/LegalDocumentPage.jsx
 * Reusable, printable compliance document layout with SEO head, cross-navigation tabs,
 * 5-country badge strip, and consistent Scraper branding (<= 500 lines).
 */

import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Mail, Globe2 } from 'lucide-react';
import SeoHead from '../seo/SeoHead';
import { LEGAL_EFFECTIVE_DATE, LEGAL_VERSION, OPERATOR_DETAILS } from '../data/legal/termsData';

const LEGAL_NAV = [
  { to: '/terms', label: 'Terms of Service' },
  { to: '/privacy', label: 'Privacy Policy' },
  { to: '/acceptable-use', label: 'Acceptable Use' },
  { to: '/dpa', label: 'DPA' },
  { to: '/refund-policy', label: 'Refund Policy' },
  { to: '/opt-out', label: 'Opt-Out & DMCA' },
  { to: '/contact', label: 'Contact & Grievance' }
];

export default function LegalDocumentPage({
  title,
  seoTitle,
  seoDescription,
  path,
  subtitle,
  badge = '5-Country Compliance · IN · US · GB · AU · AE',
  icon: Icon = ShieldCheck,
  accentBg = '#ecfdf5',
  accentColor = '#047857',
  sections = []
}) {
  const navigate = useNavigate();

  return (
    <div style={{ minHeight: '100dvh', background: '#f8fafc', color: '#0f172a', padding: '32px 16px 64px', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <SeoHead title={seoTitle || `${title} | Scraper`} description={seoDescription || subtitle} path={path} />

      <div style={{ maxWidth: 920, margin: '0 auto' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 16 }}>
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

          <nav aria-label="Legal documents" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {LEGAL_NAV.map((item) => {
              const active = item.to === path;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  style={{
                    padding: '6px 11px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    textDecoration: 'none',
                    border: active ? '1px solid #0f172a' : '1px solid #e2e8f0',
                    background: active ? '#0f172a' : '#ffffff',
                    color: active ? '#ffffff' : '#475569'
                  }}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <article style={{ background: '#ffffff', borderRadius: 20, border: '1px solid #e2e8f0', padding: 'clamp(22px, 4vw, 44px)', boxShadow: '0 10px 30px -18px rgba(15, 23, 42, 0.14)' }}>
          <header style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: 20, marginBottom: 26 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
              <div style={{ width: 46, height: 46, borderRadius: 14, background: accentBg, color: accentColor, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                <Icon size={22} />
              </div>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 800, color: accentColor, background: accentBg, padding: '3px 10px', borderRadius: 999, marginBottom: 8 }}>
                  <Globe2 size={12} /> {badge}
                </div>
                <h1 style={{ margin: '0 0 6px', fontSize: 'clamp(22px, 3vw, 32px)', fontWeight: 900, letterSpacing: '-0.025em', color: '#0b1220' }}>
                  {title}
                </h1>
                <p style={{ margin: 0, fontSize: 13.5, color: '#475569', lineHeight: 1.55 }}>{subtitle}</p>
                <div style={{ marginTop: 10, fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>
                  Effective Date: {LEGAL_EFFECTIVE_DATE} · Policy Version: {LEGAL_VERSION} · Operator: {OPERATOR_DETAILS.operatorName} ({OPERATOR_DETAILS.jurisdictionCity})
                </div>
              </div>
            </div>
          </header>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            {sections.map((sec) => (
              <section key={sec.id} id={sec.id} style={{ scrollMarginTop: 24 }}>
                <h2 style={{ margin: '0 0 10px', fontSize: 16.5, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.01em' }}>
                  {sec.heading}
                </h2>
                {(sec.paragraphs || []).map((p, idx) => (
                  <p key={idx} style={{ margin: '0 0 10px', fontSize: 13.5, color: '#334155', lineHeight: 1.7 }}>
                    {p}
                  </p>
                ))}
                {Array.isArray(sec.bullets) && sec.bullets.length > 0 && (
                  <ul style={{ margin: '8px 0 4px', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {sec.bullets.map((b, idx) => (
                      <li key={idx} style={{ fontSize: 13.2, color: '#334155', lineHeight: 1.65 }}>
                        {b}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          <footer style={{ marginTop: 32, paddingTop: 20, borderTop: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 12.5, color: '#475569' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Mail size={14} color="#047857" />
              <span>Questions, takedowns, or opt-outs? Email </span>
              <a href={`mailto:${OPERATOR_DETAILS.legalEmail}`} style={{ color: '#0f172a', fontWeight: 700 }}>{OPERATOR_DETAILS.legalEmail}</a>
              <span> or </span>
              <a href={`mailto:${OPERATOR_DETAILS.privacyEmail}`} style={{ color: '#0f172a', fontWeight: 700 }}>{OPERATOR_DETAILS.privacyEmail}</a>
            </div>
            <Link to="/contact" style={{ padding: '7px 14px', borderRadius: 10, background: '#0f172a', color: '#ffffff', textDecoration: 'none', fontWeight: 700, fontSize: 12 }}>
              Contact &amp; Grievance Desk
            </Link>
          </footer>
        </article>
      </div>
    </div>
  );
}
