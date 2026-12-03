/**
 * shared/pages/ContactsPortalHome.jsx
 * Dedicated public business contacts portal rendered on contacts.scraper.co.in/
 * (and locally at /contacts) without internal SaaS/Cockpit chrome.
 */

import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Search, MapPin, Phone, Users, ArrowRight, Globe, FileSpreadsheet, Sparkles, ExternalLink
} from 'lucide-react';
import { API_URL } from '../utils/apiConfig';
import { BRAND_NAME, BRAND_URL } from '../utils/googleSheetsLauncher';

export default function ContactsPortalHome() {
  const [directories, setDirectories] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const loadDirectory = async (qText = '') => {
    setLoading(true);
    try {
      const qs = qText ? `?q=${encodeURIComponent(qText)}` : '';
      const res = await fetch(`${API_URL}/public/directory${qs}`);
      const data = await res.json().catch(() => ({}));
      setDirectories(Array.isArray(data?.directories) ? data.directories : []);
    } catch (_) {
      setDirectories([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDirectory();
  }, []);

  const filtered = directories.filter((d) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${d.title || ''} ${d.query || ''} ${d.city || ''} ${d.slug || ''} ${d.publisherName || ''}`.toLowerCase().includes(q);
  });

  const totalLeads = directories.reduce((s, d) => s + Number(d.leadCount || 0), 0);
  const totalPhones = directories.reduce((s, d) => s + Number(d.phoneCount || 0), 0);

  return (
    <div style={{ minHeight: '100dvh', background: '#f8fafc', color: '#0b1220', display: 'flex', flexDirection: 'column' }}>
      <header style={{ background: '#ffffff', borderBottom: '1px solid #e2e8f0', padding: '12px 20px', position: 'sticky', top: 0, zIndex: 30 }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <Link to="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 9, textDecoration: 'none', color: '#0b1220' }}>
            <span style={{ width: 32, height: 32, borderRadius: 10, background: 'linear-gradient(135deg, #d97706, #b45309)', color: '#ffffff', fontWeight: 900, fontSize: 16, display: 'grid', placeItems: 'center' }}>
              S
            </span>
            <div>
              <div style={{ fontSize: 15, fontWeight: 850, letterSpacing: '-0.02em' }}>contacts.scraper.co.in</div>
              <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>Public Local Business Directory</div>
            </div>
          </Link>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <a
              href={BRAND_URL}
              target="_blank"
              rel="noreferrer"
              style={{ height: 34, padding: '0 13px', borderRadius: 9, background: '#0b1220', color: '#ffffff', fontSize: 12, fontWeight: 750, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Sparkles size={13} color="#fbbf24" /> Build Your Own on {BRAND_NAME} <ExternalLink size={11} />
            </a>
          </div>
        </div>
      </header>

      <main style={{ flex: 1, maxWidth: 1200, width: '100%', margin: '0 auto', padding: '26px 18px 40px', boxSizing: 'border-box' }}>
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28 }}
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 18,
            padding: '24px 22px',
            marginBottom: 20,
            boxShadow: '0 10px 30px -18px rgba(15, 23, 42, 0.14)'
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 11, fontWeight: 800, marginBottom: 10 }}>
            <Globe size={12} /> Verified Contacts Showcase · {BRAND_NAME}
          </div>
          <h1 style={{ margin: '0 0 8px', fontSize: 'clamp(22px, 3vw, 32px)', fontWeight: 850, letterSpacing: '-0.03em' }}>
            Browse Verified Business Contact Lists
          </h1>
          <p style={{ margin: '0 0 18px', fontSize: 14, color: '#475569', maxWidth: 680, lineHeight: 1.55 }}>
            Call directly, message on WhatsApp, open Google Maps directions, export clean CSVs, or launch any list into Google Sheets on Desktop &amp; Mobile.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 320px', maxWidth: 540, height: 44, padding: '0 14px', borderRadius: 12, border: '1.5px solid #cbd5e1', background: '#ffffff' }}>
              <Search size={16} color="#64748b" />
              <input
                id="contacts-portal-search"
                name="directorySearch"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search category, city, market, or publisher…"
                style={{ border: 'none', outline: 'none', fontSize: 14, color: '#0b1220', flex: 1, minWidth: 0 }}
              />
            </div>

            <div className="lp-tabular" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              <span><strong style={{ color: '#0b1220' }}>{directories.length}</strong> Published Lists</span>
              <span><strong style={{ color: '#b45309' }}>{totalLeads.toLocaleString()}</strong> Businesses</span>
              <span><strong style={{ color: '#047857' }}>{totalPhones.toLocaleString()}</strong> Phone Numbers</span>
            </div>
          </div>
        </motion.section>

        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#64748b', fontSize: 14 }}>Loading published business directories…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 42, background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, textAlign: 'center' }}>
            <h2 style={{ margin: '0 0 6px', fontSize: 17, fontWeight: 800 }}>No public contact lists published yet</h2>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: '#64748b' }}>
              Publish any scraped folder from Command Center, Folders, or Share Hub and check <strong>Publish to contacts.scraper.co.in</strong>.
            </p>
            <Link to="/share" style={{ height: 38, padding: '0 16px', borderRadius: 10, background: '#0b1220', color: '#ffffff', fontSize: 13, fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Open Share Hub <ArrowRight size={14} />
            </Link>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 14 }}>
            {filtered.map((item) => {
              const targetHref = item.localPath || `/s/${encodeURIComponent(item.token)}`;
              return (
                <article
                  key={item.token}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: 16,
                    padding: 16,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 12,
                    boxShadow: '0 4px 16px -8px rgba(15, 23, 42, 0.08)'
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }}>
                        <MapPin size={10} style={{ verticalAlign: 'middle' }} /> {item.city || item.country}
                      </span>
                      {item.publisherName && (
                        <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>{item.publisherName}</span>
                      )}
                    </div>
                    <h2 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 800, color: '#0b1220', lineHeight: 1.3 }}>
                      {item.title}
                    </h2>
                    {item.publisherNote && (
                      <p style={{ margin: '0 0 8px', fontSize: 12, color: '#475569', lineHeight: 1.45 }}>{item.publisherNote}</p>
                    )}
                    <div className="lp-tabular" style={{ display: 'flex', gap: 12, fontSize: 12, color: '#475569', fontWeight: 650 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Users size={12} color="#b45309" /> {item.leadCount} leads</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Phone size={12} color="#047857" /> {item.phoneCount} phones</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
                    <Link
                      to={targetHref}
                      style={{ flex: 1, height: 36, borderRadius: 9, background: '#0b1220', color: '#ffffff', fontSize: 12, fontWeight: 750, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
                    >
                      Open Contacts <ArrowRight size={13} />
                    </Link>
                    <Link
                      to={`/s/${encodeURIComponent(item.token)}?auto=sheets`}
                      style={{ height: 36, padding: '0 11px', borderRadius: 9, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: 12, fontWeight: 750, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      title="Open straight in Google Sheets"
                    >
                      <FileSpreadsheet size={13} /> Sheets
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      <footer style={{ background: '#ffffff', borderTop: '1px solid #e2e8f0', padding: '14px 20px', fontSize: 12, color: '#64748b' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <span>Public Business Directory hosted on <strong>contacts.scraper.co.in</strong></span>
          <span>Powered by <a href={BRAND_URL} target="_blank" rel="noreferrer" style={{ color: '#b45309', fontWeight: 750, textDecoration: 'none' }}>{BRAND_NAME}</a> ({BRAND_URL})</span>
        </div>
      </footer>
    </div>
  );
}
