import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  Share2, Globe, Copy, Download, Trash2, ExternalLink, Lock, Plus, CheckCircle2, FileSpreadsheet, Eye, EyeOff, RefreshCw, Contact
} from 'lucide-react';
import SingleScreenShell from '../ui/SingleScreenShell';
import LiquidButton from '../ui/LiquidButton';
import { workspaceRequest } from '../utils/workspaceApi';
import {
  BRAND_NAME,
  BRAND_URL,
  buildSheetsImportFormula,
  getAutoOpenGoogleSheets,
  setAutoOpenGoogleSheets
} from '../utils/googleSheetsLauncher';

export default function ShareHubPage() {
  const [customDomain, setCustomDomain] = useState('');
  const [savedDomain, setSavedDomain] = useState('');
  const [shares, setShares] = useState([]);
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingDomain, setSavingDomain] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [autoSheets, setAutoSheets] = useState(() => getAutoOpenGoogleSheets());
  const [form, setForm] = useState({ folderId: '', title: '', slug: '', publisherName: '', recipientEmails: '', passcode: '', expiresInHours: 0, allowCsv: true, allowVcf: true });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, fRes] = await Promise.all([
        workspaceRequest('/shares'),
        workspaceRequest('/folders')
      ]);
      const dom = sRes.customDomain || '';
      setCustomDomain(dom);
      setSavedDomain(dom);
      setShares(Array.isArray(sRes.shares) ? sRes.shares : []);
      const fl = Array.isArray(fRes.folders) ? fRes.folders : [];
      setFolders(fl);
      if (fl.length > 0 && !form.folderId) {
        setForm((p) => ({ ...p, folderId: fl[0].id }));
      }
    } catch (err) {
      toast.error(err.message || 'Could not load shared links.');
    } finally {
      setLoading(false);
    }
  }, [form.folderId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveDomain = async (e) => {
    e.preventDefault();
    setSavingDomain(true);
    try {
      const res = await workspaceRequest('/shares/domain', {
        method: 'PATCH',
        body: JSON.stringify({ customDomain })
      });
      setSavedDomain(res.customDomain || '');
      setCustomDomain(res.customDomain || '');
      toast.success(res.customDomain ? `Custom domain connected: ${res.customDomain}` : 'Reverted to default sharing domain.');
      loadAll();
    } catch (err) {
      toast.error(err.message || 'Enter a valid domain like leads.yourdomain.com');
    } finally {
      setSavingDomain(false);
    }
  };

  const handleCreateShare = async (e) => {
    e.preventDefault();
    if (!form.folderId) return toast.error('Pick a scraped folder first.');
    setCreating(true);
    try {
      const fld = folders.find((f) => f.id === form.folderId);
      const res = await workspaceRequest('/shares', {
        method: 'POST',
        body: JSON.stringify({
          folderId: form.folderId,
          title: form.title || fld?.title || `${fld?.query || 'Leads'} in ${fld?.city || ''}`,
          slug: form.slug.trim(),
          publisherName: form.publisherName.trim(),
          publishToDirectory: false,
          recipientEmails: [...new Set(form.recipientEmails.split(/[;,\n]+/).map((email) => email.trim().toLowerCase()).filter(Boolean))],
          query: fld?.query || '',
          city: fld?.city || '',
          country: fld?.country || 'IN',
          passcode: form.passcode,
          expiresInHours: Number(form.expiresInHours) || 0,
          allowCsv: form.allowCsv,
          allowVcf: form.allowVcf
        })
      });
      toast.success('Share link & Excel CSV download URL ready!');
      setForm((p) => ({ ...p, title: '', passcode: '' }));
      setShares((prev) => [res.share, ...prev]);
    } catch (err) {
      toast.error(err.message || 'Could not create share link.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (token) => {
    try {
      await workspaceRequest(`/shares/${encodeURIComponent(token)}`, { method: 'DELETE' });
      setShares((prev) => prev.map((s) => (s.token === token ? { ...s, revoked: true } : s)));
      toast.success('Share link revoked.');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const generatePin = () => {
    const pin = String(Math.floor(1000 + Math.random() * 9000));
    setForm((p) => ({ ...p, passcode: pin }));
    setShowPin(true);
  };

  const copyText = (val, label) => {
    navigator.clipboard?.writeText(val);
    toast.success(`${label} copied.`);
  };

  const activeHostPreview = savedDomain || (typeof window !== 'undefined' ? window.location.origin : 'https://scraper.co.in');

  return (
    <SingleScreenShell
      title="Share Contacts & CSV Links"
      subtitle="Send clean contact pages & Excel CSV downloads under your own domain"
      badge={`${shares.filter((s) => !s.revoked).length} active links`}
    >
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ padding: '9px 14px', borderRadius: 12, background: '#ffffff', border: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 12, color: '#334155', flexShrink: 0 }}>
          <span><strong>How sharing works:</strong> 1) Optional: bind your own domain (or use default). 2) Pick any folder &amp; optional PIN. 3) Send the live link, <strong>Google Sheets Auto-Link</strong>, or direct CSV.</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                const next = !autoSheets;
                setAutoOpenGoogleSheets(next);
                setAutoSheets(next);
                toast.success(next ? 'Auto-open CSV in Google Sheets enabled' : 'Auto-open CSV in Google Sheets paused');
              }}
              style={{
                height: 26,
                padding: '0 9px',
                borderRadius: 999,
                border: autoSheets ? '1px solid #a7f3d0' : '1px solid #cbd5e1',
                background: autoSheets ? '#ecfdf5' : '#f8fafc',
                color: autoSheets ? '#047857' : '#475569',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Google Sheets Auto-Open: {autoSheets ? 'ON' : 'OFF'}
            </button>
            <a href={BRAND_URL} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: '#b45309', fontWeight: 700, textDecoration: 'none' }}>
              {BRAND_NAME} · <code>{activeHostPreview}/s/...</code>
            </a>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(310px, 390px) minmax(0, 1fr)', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto', minHeight: 0, paddingRight: 2 }}>
            <form onSubmit={handleSaveDomain} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 800, marginBottom: 4 }}>
                <Globe size={15} color="#d97706" /> Step 1 · Custom Domain (Optional)
              </div>
              <p style={{ margin: '0 0 10px', fontSize: 11.5, color: '#475569', lineHeight: 1.5 }}>
                Want clients to open links like <code>https://leads.yourcompany.com/s/...</code>? Add one DNS CNAME pointing your subdomain here, then save it below. Leave blank to share instantly with the default URL.
              </p>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  id="share-custom-domain"
                  name="customDomain"
                  type="text"
                  value={customDomain}
                  onChange={(e) => setCustomDomain(e.target.value)}
                  placeholder="leads.yourcompany.com"
                  style={{ flex: 1, minWidth: 0, height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
                />
                <LiquidButton type="submit" variant="primary" size="sm" loading={savingDomain} style={{ height: 34, padding: '0 12px', fontSize: 11.5 }}>
                  Save
                </LiquidButton>
              </div>
              {savedDomain && (
                <div style={{ marginTop: 8, fontSize: 11, color: '#047857', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <CheckCircle2 size={12} /> Custom domain active: {savedDomain}
                </div>
              )}
            </form>

            <form onSubmit={handleCreateShare} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 800 }}>
                <Plus size={15} color="#059669" /> Step 2 · Create Share &amp; CSV Link
              </div>

              <div>
                <label htmlFor="share-folder-select" style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Pick Scraped Folder</label>
                <select
                  id="share-folder-select"
                  name="folderId"
                  value={form.folderId}
                  onChange={(e) => setForm((p) => ({ ...p, folderId: e.target.value }))}
                  style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff' }}
                >
                  {folders.length === 0 && <option value="">No folders yet — run a search first</option>}
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>{f.title} ({f.totalLeads || 0} leads)</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="share-link-title" style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Page Title Shown to Clients (optional)</label>
                <input
                  id="share-link-title"
                  name="shareTitle"
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g. Palnadu Paint Stores Contact Sheet"
                  style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
                />
              </div>

              <div>
                <label htmlFor="share-link-slug" style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Webpage Slug (`contacts.scraper.co.in/l/...`)</label>
                <input
                  id="share-link-slug"
                  name="shareSlug"
                  type="text"
                  value={form.slug}
                  onChange={(e) => setForm((p) => ({ ...p, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-') }))}
                  placeholder="auto-generated-from-title"
                  style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
                />
              </div>

              <div>
                <label htmlFor="share-invite-emails" style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Invited account emails</label>
                <textarea id="share-invite-emails" required value={form.recipientEmails} onChange={(e) => setForm((p) => ({ ...p, recipientEmails: e.target.value }))} placeholder="person@example.com, teammate@company.com" rows={2} style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, resize: 'vertical' }} />
                <div style={{ fontSize: 10.5, color: '#64748b', marginTop: 4 }}>Only the owner and listed, signed-in email addresses can view or export this page.</div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <label htmlFor="share-passcode" style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>PIN Lock (optional)</label>
                    <button type="button" onClick={generatePin} style={{ border: 'none', background: 'transparent', color: '#b45309', fontSize: 10.5, fontWeight: 750, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <RefreshCw size={10} /> Random
                    </button>
                  </div>
                  <div style={{ position: 'relative', display: 'flex' }}>
                    <input
                      id="share-passcode"
                      name="passcode"
                      type={showPin ? 'text' : 'password'}
                      value={form.passcode}
                      onChange={(e) => setForm((p) => ({ ...p, passcode: e.target.value }))}
                      placeholder="Optional extra PIN"
                      style={{ width: '100%', height: 34, padding: '0 30px 0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
                    />
                    <button type="button" onClick={() => setShowPin((v) => !v)} aria-label="Toggle PIN visibility" style={{ position: 'absolute', right: 6, top: 8, border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}>
                      {showPin ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="share-expiry" style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Auto-Expire Link</label>
                  <select
                    id="share-expiry"
                    name="expiresInHours"
                    value={form.expiresInHours}
                    onChange={(e) => setForm((p) => ({ ...p, expiresInHours: Number(e.target.value) }))}
                    style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff' }}
                  >
                    <option value={0}>Never expires</option>
                    <option value={24}>24 hours</option>
                    <option value={168}>7 days</option>
                    <option value={720}>30 days</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 14, fontSize: 11.5, fontWeight: 600 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input id="share-allow-csv" name="allowCsv" type="checkbox" checked={form.allowCsv} onChange={(e) => setForm((p) => ({ ...p, allowCsv: e.target.checked }))} />
                  Excel CSV download
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input id="share-allow-vcf" name="allowVcf" type="checkbox" checked={form.allowVcf} onChange={(e) => setForm((p) => ({ ...p, allowVcf: e.target.checked }))} />
                  Phone Contacts (.vcf)
                </label>
              </div>

              <LiquidButton type="submit" variant="primary" size="md" icon={Share2} loading={creating} disabled={!form.folderId}>
                Generate Share Link
              </LiquidButton>
            </form>
          </div>

          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <FileSpreadsheet size={16} color="#059669" /> Step 3 · Live Shared Portals &amp; CSV Links ({shares.length})
              </h2>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 9 }}>
              {loading ? (
                <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: 13 }}>Loading shared links…</div>
              ) : shares.length === 0 ? (
                <div style={{ padding: 36, textAlign: 'center', color: '#64748b', fontSize: 13 }}>
                  No share links yet. Choose a scraped folder on the left and click <strong>Generate Share Link</strong>.
                </div>
              ) : (
                shares.map((s) => (
                  <div
                    key={s.token}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      border: '1px solid #e2e8f0',
                      background: s.revoked ? '#f8fafc' : '#ffffff',
                      opacity: s.revoked ? 0.6 : 1,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0b1220', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>{s.title}</span>
                          {s.hasPasscode && <Lock size={12} color="#d97706" title="Protected with PIN" />}
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: s.revoked ? '#fff1f2' : '#ecfdf5', color: s.revoked ? '#be123c' : '#047857' }}>
                            {s.revoked ? 'Revoked' : `${s.leadCount} contacts`}
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                          {s.phoneCount} phones · {s.viewCount} views · {s.downloadCount} downloads · Domain: <b>{s.origin}</b>
                        </div>
                      </div>

                      {!s.revoked && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" onClick={() => copyText(s.googleSheetsUrl || `${s.shareUrl}?auto=sheets`, 'Google Sheets auto-open link')} title="Anyone opening this link auto-launches Google Sheets on Mobile or Desktop" style={{ height: 28, padding: '0 9px', borderRadius: 7, border: 'none', background: '#047857', color: '#ffffff', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <FileSpreadsheet size={11} /> Sheets Link
                          </button>
                          <button type="button" onClick={() => copyText(s.shareUrl, 'Portal link')} title="Copy link to web contact viewer" style={{ height: 28, padding: '0 9px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Copy size={11} /> Copy Link
                          </button>
                          {s.allowCsv && (
                            <>
                              <button type="button" onClick={() => copyText(s.csvUrl, 'Direct CSV link')} title="Copy direct CSV download link" style={{ height: 28, padding: '0 9px', borderRadius: 7, border: '1px solid #a7f3d0', background: '#ecfdf5', color: '#047857', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <Download size={11} /> CSV URL
                              </button>
                              <button type="button" onClick={() => copyText(buildSheetsImportFormula(s.csvUrl), '=IMPORTDATA formula')} title="Paste inside cell A1 of Google Sheets for live auto-sync" style={{ height: 28, padding: '0 9px', borderRadius: 7, border: '1px solid #fde68a', background: '#fffbeb', color: '#b45309', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <Copy size={11} /> IMPORTDATA
                              </button>
                            </>
                          )}
                          {s.allowVcf && (
                            <button type="button" onClick={() => copyText(s.vcfUrl, 'Phone vCard (.vcf) link')} title="Copy direct mobile contacts vCard download" style={{ height: 28, padding: '0 9px', borderRadius: 7, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#334155', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Contact size={11} /> Copy vCard
                            </button>
                          )}
                          <a href={s.localPath || `/s/${encodeURIComponent(s.token)}`} target="_blank" rel="noreferrer" style={{ height: 28, padding: '0 9px', borderRadius: 7, border: '1px solid #0b1220', background: '#0b1220', color: '#ffffff', fontSize: 11, fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <ExternalLink size={11} /> Webpage
                          </a>
                          <button type="button" onClick={() => handleRevoke(s.token)} title="Disable share link" style={{ height: 28, padding: '0 8px', borderRadius: 7, border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </SingleScreenShell>
  );
}
