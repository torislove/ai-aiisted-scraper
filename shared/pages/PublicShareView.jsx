import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  Download, Phone, Globe, MapPin, Lock, Search, Contact, FileSpreadsheet,
  ExternalLink, LayoutGrid, Table2, Share2, MessageSquare, Check, ShieldCheck
} from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';
import HeroBrandLockup from '../ui/HeroBrandLockup';
import { API_URL, getAuthToken } from '../utils/apiConfig';
import { buildLeadCsv } from '../../client/src/v2/utils/leadSource.js';
import {
  BRAND_NAME,
  BRAND_URL,
  downloadPortableHtmlSheet,
  launchCsvInGoogleSheets
} from '../utils/googleSheetsLauncher';

export default function PublicShareView() {
  const { token, slug, '*': wildcard } = useParams();
  const lookupKey = token || slug || String(wildcard || '').replace(/^\/+|\/+$/g, '').split('/')[0] || '';
  const location = useLocation();
  const autoLaunchedRef = useRef(false);
  const [passcode, setPasscode] = useState('');
  const [exportToken, setExportToken] = useState('');
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [share, setShare] = useState(null);
  const [leads, setLeads] = useState([]);
  const [filter, setFilter] = useState('');
  const [quickFilter, setQuickFilter] = useState('all'); // all | mobile | whatsapp | web | email
  const [zoneFilter, setZoneFilter] = useState('');
  const [viewMode, setViewMode] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 820 ? 'cards' : 'cards'));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);

  const authHeaders = () => {
    const headers = new Headers();
    let token = getAuthToken();
    try {
      const raw = localStorage.getItem('scraper.session.v1') || sessionStorage.getItem('scraper.session.v1');
      token = token || (raw ? JSON.parse(raw)?.token : '');
    } catch (_) { /* use token helper */ }
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  };

  const loadShare = async (pin = '') => {
    setLoading(true);
    setError('');
    try {
      const hasPin = Boolean(String(pin || '').trim());
      const url = hasPin
        ? `${API_URL}/public/shares/${encodeURIComponent(lookupKey)}/unlock`
        : `${API_URL}/public/shares/${encodeURIComponent(lookupKey)}`;
      const headers = authHeaders();
      if (hasPin) headers.set('Content-Type', 'application/json');
      const res = await fetch(url, { method: hasPin ? 'POST' : 'GET', headers, credentials: 'include', ...(hasPin ? { body: JSON.stringify({ passcode: pin }) } : {}) });
      const data = await res.json();
      if ((res.status === 401 || res.status === 429) && data?.requiresPasscode) {
        setNeedsPasscode(true);
        if (data?.error && hasPin) setError(data.error);
        setLoading(false);
        return;
      }
      if (res.status === 401) setNeedsSignIn(true);
      else setNeedsSignIn(false);
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Share link unavailable');
      setNeedsPasscode(false);
      setExportToken(data.exportToken || '');
      setShare(data.share);
      setLeads(Array.isArray(data.leads) ? data.leads : []);
    } catch (err) {
      setError(err.message || 'Could not load shared leads.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    autoLaunchedRef.current = false;
    loadShare();
  }, [lookupKey]);

  const zones = useMemo(() => {
    const set = new Set();
    leads.forEach((l) => {
      const z = String(l.zone || l.locality || '').trim();
      if (z) set.add(z);
    });
    return Array.from(set).sort();
  }, [leads]);

  const metrics = useMemo(() => ({
    mobiles: leads.filter((l) => l.mobilePhone || l.phone).length,
    whatsapp: leads.filter((l) => l.whatsappLink).length,
    webs: leads.filter((l) => l.website).length,
    emails: leads.filter((l) => l.email).length
  }), [leads]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return leads.filter((l) => {
      if (quickFilter === 'mobile' && !(l.mobilePhone || l.phone)) return false;
      if (quickFilter === 'whatsapp' && !l.whatsappLink) return false;
      if (quickFilter === 'web' && !l.website) return false;
      if (quickFilter === 'email' && !l.email) return false;
      if (zoneFilter && String(l.zone || l.locality || '').trim() !== zoneFilter) return false;
      if (!q) return true;
      return `${l.name || ''} ${l.category || ''} ${l.phone || ''} ${l.mobilePhone || ''} ${l.address || ''} ${l.zone || ''} ${l.city || ''}`.toLowerCase().includes(q);
    });
  }, [leads, filter, quickFilter, zoneFilter]);

  const shareToken = share?.token || lookupKey;

  const exportUrl = (fmt) => {
    const et = exportToken ? `&et=${encodeURIComponent(exportToken)}` : '';
    return `${API_URL}/public/shares/${encodeURIComponent(shareToken)}/export?format=${fmt}${et}`;
  };

  const buildLocalCsvText = (rows = []) => buildLeadCsv(rows, {
    query: share?.query || '', city: share?.city || '', country: share?.country || ''
  });

  const handleOpenGoogleSheets = () => {
    if (!leads.length) return;
    const win = window.open('about:blank', '_blank');
    const csvText = buildLocalCsvText(leads);
    void launchCsvInGoogleSheets({
      csvText,
      title: share?.title || `${BRAND_NAME} Contacts`,
      shareUrl: share?.contactsUrl || (typeof window !== 'undefined' ? window.location.href : ''),
      targetWindow: win
    });
  };

  useEffect(() => {
    if (loading || needsPasscode || !leads.length || autoLaunchedRef.current) return;
    const params = new URLSearchParams(location.search || '');
    if (params.get('auto') === 'sheets' || params.get('open') === 'sheets') {
      autoLaunchedRef.current = true;
      handleOpenGoogleSheets();
    }
  }, [loading, needsPasscode, leads.length, location.search]);

  const publicUrl = share?.contactsUrl || (typeof window !== 'undefined' ? window.location.href : '');
  const copyPageLink = () => {
    navigator.clipboard?.writeText(publicUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const downloadProtectedExport = async (format) => {
    try {
      const res = await fetch(exportUrl(format), { headers: authHeaders(), credentials: 'include' });
      if (res.status === 401) {
        window.location.href = `/login?next=${encodeURIComponent(`${location.pathname}${location.search}`)}`;
        return;
      }
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Export is unavailable.');
      const blob = await res.blob();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${share?.title || 'contacts'}.${format === 'vcf' ? 'vcf' : 'csv'}`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (err) { setError(err.message || 'Export failed.'); }
  };

  return (
    <div style={{ minHeight: '100dvh', background: '#f8fafc', color: '#0b1220', display: 'flex', flexDirection: 'column' }}>
      <header style={{ background: '#ffffff', borderBottom: '1px solid #e2e8f0', padding: '10px 18px', position: 'sticky', top: 0, zIndex: 35 }}>
        <div style={{ maxWidth: 1280, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Link to="/contacts" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, textDecoration: 'none', color: '#0b1220' }} title="Browse all published lists">
              <HeroBrandLockup iconOnly />
              <span style={{ fontSize: 13.5, fontWeight: 850 }}>contacts.scraper.co.in</span>
            </Link>
            {share?.publisherName && (
              <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e' }}>
                {share.publisherName}
              </span>
            )}
          </div>

          {share && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleOpenGoogleSheets}
                style={{ height: 36, padding: '0 13px', borderRadius: 9, border: 'none', background: '#047857', color: '#ffffff', fontSize: 12, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', boxShadow: '0 4px 12px -4px rgba(4, 120, 87, 0.45)' }}
              >
                <FileSpreadsheet size={14} /> Open in Google Sheets
              </button>
              {share.allowCsv && (
                <button
                  type="button"
                  onClick={() => downloadProtectedExport('csv')}
                  style={{ height: 36, padding: '0 11px', borderRadius: 9, border: '1px solid #0b1220', background: '#0b1220', color: '#ffffff', fontSize: 12, fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Download size={13} /> CSV
                </button>
              )}
              <button
                type="button"
                onClick={() => downloadPortableHtmlSheet(buildLocalCsvText(leads), share?.title || 'contacts', { title: share?.title || 'Contacts', shareUrl: publicUrl })}
                style={{ height: 36, padding: '0 11px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0b1220', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                title="Save standalone offline webpage"
              >
                <ExternalLink size={13} /> HTML Sheet
              </button>
              {share.allowVcf && (
                <button type="button" onClick={() => downloadProtectedExport('vcf')} style={{ height: 36, padding: '0 11px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0b1220', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Contact size={13} /> Save Contacts
                </button>
              )}
              <button
                type="button"
                onClick={copyPageLink}
                style={{ height: 36, padding: '0 11px', borderRadius: 9, border: '1px solid #fde68a', background: '#fffbeb', color: '#b45309', fontSize: 12, fontWeight: 750, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                {copiedLink ? <Check size={13} /> : <Share2 size={13} />} {copiedLink ? 'Copied URL' : 'Share Page'}
              </button>
            </div>
          )}
        </div>
      </header>

      <main style={{ flex: 1, maxWidth: 1280, width: '100%', margin: '0 auto', padding: '18px 16px 36px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {needsPasscode ? (
          <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24 }}>
            <form onSubmit={(e) => { e.preventDefault(); loadShare(passcode); }} style={{ width: 'min(380px, 100%)', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 24, textAlign: 'center', boxShadow: '0 12px 30px -14px rgba(15, 23, 42, 0.14)' }}>
              <Lock size={28} color="#d97706" style={{ margin: '0 auto 10px' }} />
              <h1 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 800 }}>Passcode Protected Directory</h1>
              <p style={{ margin: '0 0 14px', fontSize: 13, color: '#64748b' }}>Enter the access code provided with this contacts link. Protected by 5-attempt lockout.</p>
              {error && <div style={{ marginBottom: 10, padding: '8px 10px', borderRadius: 8, background: '#fff1f2', border: '1px solid #fecdd3', color: '#be123c', fontSize: 12, fontWeight: 700 }}>{error}</div>}
              <input
                id="public-share-passcode"
                name="passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter passcode"
                style={{ width: '100%', height: 40, padding: '0 12px', borderRadius: 10, border: '1px solid #cbd5e1', marginBottom: 10, boxSizing: 'border-box' }}
              />
              <LiquidButton type="submit" variant="primary" size="md" style={{ width: '100%' }}>Unlock Contacts</LiquidButton>
            </form>
          </div>
        ) : loading ? (
          <div style={{ padding: 54, textAlign: 'center', color: '#64748b', fontSize: 14 }}>Loading verified business directory…</div>
        ) : error ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#be123c', fontWeight: 700, fontSize: 15 }}>
            {error}
            {needsSignIn && <div style={{ marginTop: 14 }}><a href={`/login?next=${encodeURIComponent(`${location.pathname}${location.search}`)}`} style={{ display: 'inline-flex', padding: '9px 16px', borderRadius: 9, background: '#0f172a', color: '#fff', textDecoration: 'none', fontSize: 12 }}>Sign in with an invited email</a></div>}
          </div>
        ) : (
          <>
            <section style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: '18px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 5 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 999, background: share?.hasPasscode ? '#fffbeb' : (share?.publishToDirectory ? '#ecfdf5' : '#f8fafc'), border: `1px solid ${share?.hasPasscode ? '#fde68a' : (share?.publishToDirectory ? '#a7f3d0' : '#cbd5e1')}`, color: share?.hasPasscode ? '#b45309' : (share?.publishToDirectory ? '#047857' : '#334155'), fontSize: 10.5, fontWeight: 800 }}>
                    <ShieldCheck size={11} />
                    {share?.hasPasscode ? 'PIN Locked · Signed Export Token' : (share?.publishToDirectory ? 'Verified Public Directory' : 'Unlisted Private Vault · No-Index')}
                  </span>
                  {share?.expiresAt > 0 && (
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b' }}>
                      Expires {new Date(share.expiresAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
                <h1 style={{ margin: '0 0 4px', fontSize: 'clamp(19px, 2.5vw, 26px)', fontWeight: 850, color: '#0b1220' }}>{share?.title}</h1>
                <div style={{ fontSize: 12.5, color: '#475569' }}>
                  {share?.city ? `${share.city} · ` : ''}Published on <strong>{share?.customDomain ? share.customDomain.replace(/^https?:\/\//, '') : 'contacts.scraper.co.in'}</strong>
                  {share?.publisherNote ? ` · ${share.publisherNote}` : ''}
                </div>
              </div>

              <div className="lp-tabular" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ padding: '6px 11px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12, fontWeight: 750 }}>{leads.length} Businesses</span>
                <span style={{ padding: '6px 11px', borderRadius: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: 12, fontWeight: 750 }}>{metrics.mobiles} Mobiles</span>
                <span style={{ padding: '6px 11px', borderRadius: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: 12, fontWeight: 750 }}>{metrics.whatsapp} WhatsApp</span>
                <span style={{ padding: '6px 11px', borderRadius: 10, background: '#f0f9ff', border: '1px solid #bae6fd', color: '#0369a1', fontSize: 12, fontWeight: 750 }}>{metrics.webs} Websites</span>
              </div>
            </section>

            <section style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: '12px 14px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, flex: '1 1 320px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flex: '1 1 220px', maxWidth: 340, border: '1px solid #cbd5e1', borderRadius: 9, padding: '0 10px', height: 36 }}>
                  <Search size={14} color="#64748b" />
                  <input
                    id="public-share-filter"
                    name="shareFilter"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Search name, phone, area…"
                    style={{ border: 'none', outline: 'none', fontSize: 13, flex: 1, minWidth: 0 }}
                  />
                </div>

                {zones.length > 0 && (
                  <select
                    aria-label="Filter by zone"
                    value={zoneFilter}
                    onChange={(e) => setZoneFilter(e.target.value)}
                    style={{ height: 36, padding: '0 10px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 12, fontWeight: 650 }}
                  >
                    <option value="">All Zones ({zones.length})</option>
                    {zones.map((z) => <option key={z} value={z}>{z}</option>)}
                  </select>
                )}

                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {[
                    { id: 'all', label: `All (${leads.length})` },
                    { id: 'mobile', label: `Mobile (${metrics.mobiles})` },
                    { id: 'whatsapp', label: `WhatsApp (${metrics.whatsapp})` },
                    { id: 'web', label: `Web (${metrics.webs})` }
                  ].map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setQuickFilter(chip.id)}
                      style={{
                        height: 30,
                        padding: '0 10px',
                        borderRadius: 999,
                        border: quickFilter === chip.id ? '1px solid #0b1220' : '1px solid #e2e8f0',
                        background: quickFilter === chip.id ? '#0b1220' : '#f8fafc',
                        color: quickFilter === chip.id ? '#ffffff' : '#334155',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', padding: 2, borderRadius: 9, background: '#f1f5f9', border: '1px solid #e2e8f0' }}>
                  <button type="button" onClick={() => setViewMode('cards')} style={{ height: 28, padding: '0 9px', borderRadius: 7, border: 'none', background: viewMode === 'cards' ? '#ffffff' : 'transparent', color: '#0b1220', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <LayoutGrid size={12} /> Cards
                  </button>
                  <button type="button" onClick={() => setViewMode('table')} style={{ height: 28, padding: '0 9px', borderRadius: 7, border: 'none', background: viewMode === 'table' ? '#ffffff' : 'transparent', color: '#0b1220', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Table2 size={12} /> Table
                  </button>
                </div>
              </div>
            </section>

            {viewMode === 'cards' ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 12 }}>
                {filtered.slice(0, 500).map((l, idx) => (
                  <article key={l.id || idx} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 10 }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                        <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: '#0b1220' }}>{l.name}</h3>
                        {l.rating != null && (
                          <span className="lp-tabular" style={{ fontSize: 11, fontWeight: 800, padding: '1px 6px', borderRadius: 6, background: '#fffbeb', color: '#b45309', flexShrink: 0 }}>★ {l.rating}</span>
                        )}
                      </div>
                      <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{l.category || l.subcategory}{l.zone ? ` · ${l.zone}` : ''}</div>
                      {l.address && (
                        <div style={{ fontSize: 12, color: '#334155', marginTop: 7, lineHeight: 1.45, display: 'flex', gap: 5 }}>
                          <MapPin size={12} color="#d97706" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{l.address}</span>
                        </div>
                      )}
                      {l.email && <div style={{ fontSize: 11.5, color: '#475569', marginTop: 4 }}>{l.email}</div>}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 9, borderTop: '1px solid #f1f5f9' }}>
                      {(l.mobilePhone || l.phone) && (
                        <a href={`tel:${String(l.mobilePhone || l.phone).replace(/\s+/g, '')}`} style={{ minHeight: 34, padding: '0 10px', borderRadius: 8, background: '#0b1220', color: '#ffffff', fontSize: 11.5, fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Phone size={12} /> {l.mobilePhone || l.phone}
                        </a>
                      )}
                      {l.whatsappLink && (
                        <a href={l.whatsappLink} target="_blank" rel="noreferrer" style={{ minHeight: 34, padding: '0 10px', borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: 11.5, fontWeight: 750, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <MessageSquare size={12} /> WhatsApp
                        </a>
                      )}
                      {l.mapsLink && (
                        <a href={l.mapsLink} target="_blank" rel="noreferrer" style={{ minHeight: 34, padding: '0 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #cbd5e1', color: '#334155', fontSize: 11.5, fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <MapPin size={12} /> Maps
                        </a>
                      )}
                      {l.website && (
                        <a href={l.website} target="_blank" rel="noreferrer" style={{ minHeight: 34, padding: '0 10px', borderRadius: 8, background: '#f0f9ff', border: '1px solid #bae6fd', color: '#0369a1', fontSize: 11.5, fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Globe size={12} /> Web
                        </a>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, overflow: 'auto' }}>
                <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead style={{ background: '#f8fafc' }}>
                    <tr>
                      <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: 11.5 }}>Business</th>
                      <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: 11.5 }}>Phone &amp; WhatsApp</th>
                      <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: 11.5 }}>Location / Zone</th>
                      <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: 11.5 }}>Web, Maps &amp; Email</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, 500).map((l, idx) => (
                      <tr key={l.id || idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '10px 12px', fontSize: 12.5 }}>
                          <b style={{ color: '#0b1220' }}>{l.name}</b>
                          <div style={{ fontSize: 11, color: '#64748b' }}>{l.category || l.subcategory}</div>
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 12 }}>
                          {(l.mobilePhone || l.phone) ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <a href={`tel:${String(l.mobilePhone || l.phone).replace(/\s+/g, '')}`} style={{ color: '#047857', fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <Phone size={11} /> {l.mobilePhone || l.phone}
                              </a>
                              {l.whatsappLink && (
                                <a href={l.whatsappLink} target="_blank" rel="noreferrer" style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 6, background: '#ecfdf5', color: '#047857', textDecoration: 'none', fontWeight: 700 }}>
                                  WhatsApp
                                </a>
                              )}
                            </div>
                          ) : <span style={{ color: '#94a3b8' }}>—</span>}
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 12, color: '#334155' }}>
                          <span>{l.address || l.city}</span>
                          {l.zone && <span style={{ marginLeft: 6, fontSize: 10.5, padding: '1px 6px', borderRadius: 6, background: '#f1f5f9', color: '#334155' }}>{l.zone}</span>}
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 12 }}>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            {l.mapsLink && <a href={l.mapsLink} target="_blank" rel="noreferrer" style={{ color: '#b45309', fontWeight: 650 }}>Maps</a>}
                            {l.website && <a href={l.website} target="_blank" rel="noreferrer" style={{ color: '#0369a1', fontWeight: 650 }}>Website</a>}
                          </div>
                          {l.email && <div style={{ fontSize: 11, color: '#475569' }}>{l.email}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </main>

      <footer style={{ background: '#ffffff', borderTop: '1px solid #e2e8f0', padding: '12px 18px', fontSize: 12, color: '#64748b' }}>
        <div style={{ maxWidth: 1280, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span>Hosted on <strong>contacts.scraper.co.in</strong> · <strong style={{ color: '#0b1220' }}>{BRAND_NAME}</strong></span>
          <a href={BRAND_URL} target="_blank" rel="noreferrer" style={{ color: '#b45309', fontWeight: 750, textDecoration: 'none' }}>{BRAND_URL}</a>
        </div>
      </footer>
    </div>
  );
}
