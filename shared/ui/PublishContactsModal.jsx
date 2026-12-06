/**
 * shared/ui/PublishContactsModal.jsx
 * Global Publish & Send Webpage modal usable from Cockpit, Folders, Table Dock, and Share Hub.
 * Generates both local-dev preview URLs (/l/:slug) and branded contacts.scraper.co.in URLs.
 */

import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Globe, Share2, Copy, ExternalLink, MessageSquare, FileSpreadsheet,
  Lock, Eye, EyeOff, X, CheckCircle2, Sparkles
} from 'lucide-react';
import { workspaceRequest } from '../utils/workspaceApi';
import { BRAND_NAME, BRAND_URL } from '../utils/googleSheetsLauncher';

export function openPublishContactsModal(payload = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('scraper:open-publish-modal', { detail: payload || {} }));
}

function toSlug(raw = '') {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '')
    .slice(0, 64);
}

function cleanSlugInput(raw = '') {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .slice(0, 64);
}

export default function PublishContactsModal() {
  const [payload, setPayload] = useState(null);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [publisherName, setPublisherName] = useState('');
  const [publisherNote, setPublisherNote] = useState('');
  const [passcode, setPasscode] = useState('');
  const [expiresInHours, setExpiresInHours] = useState(0);
  const [allowCsv, setAllowCsv] = useState(true);
  const [allowVcf, setAllowVcf] = useState(true);
  const [recipientEmails, setRecipientEmails] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [saving, setSaving] = useState(false);
  const [published, setPublished] = useState(null);

  useEffect(() => {
    const onOpen = (ev) => {
      const d = ev?.detail || {};
      const defaultTitle = d.title
        || [d.query, d.city || d.country].filter(Boolean).join(' in ')
        || 'Verified Business Contacts';
      const defaultSlug = toSlug([d.query, d.city, d.country].filter(Boolean).join('-')) || toSlug(defaultTitle);
      setPayload(d);
      setTitle(defaultTitle);
      setSlug(defaultSlug);
      setPublisherName(d.publisherName || '');
      setPublisherNote(d.publisherNote || '');
      setPasscode('');
      setRecipientEmails('');
      setPublished(null);
    };
    window.addEventListener('scraper:open-publish-modal', onOpen);
    return () => window.removeEventListener('scraper:open-publish-modal', onOpen);
  }, []);

  if (!payload) return null;

  const close = () => {
    setPayload(null);
    setPublished(null);
  };

  const handlePublish = async (e) => {
    e.preventDefault();
    const invites = [...new Set(recipientEmails.split(/[;,\n]+/).map((email) => email.trim().toLowerCase()).filter(Boolean))];
    if (!invites.length) return toast.error('Add at least one invited account email.');
    setSaving(true);
    try {
      const res = await workspaceRequest('/shares', {
        method: 'POST',
        body: JSON.stringify({
          title,
          slug: cleanSlugInput(slug).replace(/^-+|-+$/g, ''),
          query: payload.query || '',
          city: payload.city || '',
          country: payload.country || 'IN',
          folderId: payload.folderId || '',
          sessionId: payload.sessionId || '',
          leadIds: payload.leadIds || [],
          leads: Array.isArray(payload.leads) ? payload.leads : [],
          publishToDirectory: false,
          recipientEmails: invites,
          publisherName,
          publisherNote,
          passcode: passcode.trim(),
          expiresInHours: Number(expiresInHours) || 0,
          allowCsv,
          allowVcf
        })
      });
      if (!res?.ok || !res?.share) throw new Error(res?.error || 'Could not publish contacts page.');
      setPublished(res.share);
      const localUrl = res.share.localPath && typeof window !== 'undefined'
        ? `${window.location.origin}${res.share.localPath}`
        : (res.share.webpageUrl || res.share.shareUrl);
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(localUrl).catch(() => {});
      }
      toast.success('Webpage published & link copied!');
    } catch (err) {
      toast.error(err?.message || 'Unable to publish webpage.');
    } finally {
      setSaving(false);
    }
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const localHref = published?.localPath || (published?.token ? `/s/${published.token}` : '');
  const liveTestUrl = localHref ? `${currentOrigin}${localHref}` : (published?.webpageUrl || '');
  const contactsUrl = published?.contactsUrl || '';
  const whatsAppHref = liveTestUrl
    ? `https://wa.me/?text=${encodeURIComponent(`${published?.title || title}\nBrowse contacts, call, WhatsApp & open in Google Sheets:\n${contactsUrl || liveTestUrl}`)}`
    : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Publish Contacts Webpage"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 110,
        background: 'rgba(11, 18, 32, 0.56)',
        backdropFilter: 'blur(6px)',
        display: 'grid',
        placeItems: 'center',
        padding: 16
      }}
      onClick={close}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(520px, 100%)',
          maxHeight: '92dvh',
          overflowY: 'auto',
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 18,
          padding: 20,
          boxShadow: '0 24px 60px -16px rgba(15, 23, 42, 0.3)',
          color: '#0b1220'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div style={{ width: 34, height: 34, borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', color: '#b45309', display: 'grid', placeItems: 'center' }}>
              <Globe size={18} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 850 }}>Publish Contacts Webpage</h2>
              <div style={{ fontSize: 11.5, color: '#64748b' }}>Share via <strong>contacts.scraper.co.in</strong> &amp; Local Dev</div>
            </div>
          </div>
          <button type="button" onClick={close} aria-label="Close publish dialog" style={{ width: 30, height: 30, borderRadius: 8, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569', cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
            <X size={15} />
          </button>
        </div>

        {!published ? (
          <form onSubmit={handlePublish} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            <div>
              <label htmlFor="pub-title" style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Webpage Title</label>
              <input
                id="pub-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                style={{ width: '100%', height: 38, padding: '0 11px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 13, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label htmlFor="pub-slug" style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Custom Webpage URL Slug</label>
              <div style={{ display: 'flex', alignItems: 'center', border: '1px solid #cbd5e1', borderRadius: 9, overflow: 'hidden', background: '#f8fafc' }}>
                <span style={{ padding: '0 10px', fontSize: 11.5, fontWeight: 700, color: '#475569', whiteSpace: 'nowrap' }}>contacts.scraper.co.in/l/</span>
                <input
                  id="pub-slug"
                  value={slug}
                  onChange={(e) => setSlug(cleanSlugInput(e.target.value))}
                  placeholder="imitation-jewellery-guntur"
                  style={{ flex: 1, height: 36, padding: '0 10px', border: 'none', outline: 'none', background: '#ffffff', fontSize: 12.5, minWidth: 0 }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label htmlFor="pub-name" style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Your Brand / Name (Optional)</label>
                <input
                  id="pub-name"
                  value={publisherName}
                  onChange={(e) => setPublisherName(e.target.value)}
                  placeholder="e.g. Acme Sales Team"
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12.5, boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label htmlFor="pub-pin" style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 4 }}>PIN Lock (Optional)</label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="pub-pin"
                    type={showPin ? 'text' : 'password'}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Optional extra PIN"
                    style={{ width: '100%', height: 36, padding: '0 32px 0 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12.5, boxSizing: 'border-box' }}
                  />
                  <button type="button" onClick={() => setShowPin((v) => !v)} aria-label="Toggle PIN" style={{ position: 'absolute', right: 8, top: 9, border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}>
                    {showPin ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="pub-note" style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Short Page Description (Optional)</label>
              <input
                id="pub-note"
                value={publisherNote}
                onChange={(e) => setPublisherNote(e.target.value)}
                placeholder="Verified local suppliers & showrooms — click Call or WhatsApp directly"
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12.5, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: '8px 10px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <div>
                <label htmlFor="pub-expiry" style={{ display: 'block', fontSize: 11, fontWeight: 750, color: '#475569', marginBottom: 4 }}>Link Expiry (Security)</label>
                <select
                  id="pub-expiry"
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(Number(e.target.value))}
                  style={{ width: '100%', height: 32, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 12, fontWeight: 650 }}
                >
                  <option value={0}>No expiry (revoke anytime)</option>
                  <option value={24}>Expire after 24 hours</option>
                  <option value={168}>Expire after 7 days</option>
                  <option value={720}>Expire after 30 days</option>
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 650, color: '#0b1220', cursor: 'pointer' }}>
                  <input type="checkbox" checked={allowCsv} onChange={(e) => setAllowCsv(e.target.checked)} />
                  <span>Allow CSV / Sheets export</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 650, color: '#0b1220', cursor: 'pointer' }}>
                  <input type="checkbox" checked={allowVcf} onChange={(e) => setAllowVcf(e.target.checked)} />
                  <span>Allow vCard mobile save</span>
                </label>
              </div>
            </div>

            <div>
              <label htmlFor="pub-invite-emails" style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Invited Scraper account emails</label>
              <textarea id="pub-invite-emails" required value={recipientEmails} onChange={(e) => setRecipientEmails(e.target.value)} placeholder="person@example.com, teammate@company.com" rows={2} style={{ width: '100%', padding: '9px 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12.5, boxSizing: 'border-box', resize: 'vertical' }} />
              <div style={{ marginTop: 4, fontSize: 11, lineHeight: 1.4, color: '#64748b' }}>Only the owner and these signed-in email addresses can view or export this page. Send the link after publishing; recipients must sign in with an invited address.</div>
            </div>

            <button
              type="submit"
              disabled={saving}
              style={{
                height: 40,
                borderRadius: 10,
                border: 'none',
                background: '#0b1220',
                color: '#ffffff',
                fontSize: 13,
                fontWeight: 800,
                cursor: saving ? 'wait' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7
              }}
            >
              <Share2 size={14} /> {saving ? 'Publishing Webpage…' : 'Publish for invited users'}
            </button>
          </form>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ padding: 12, borderRadius: 12, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle2 size={16} color="#047857" />
              <span>Published <strong>{published.leadCount}</strong> contacts for invited accounts.</span>
            </div>
            <div style={{ padding: '8px 10px', borderRadius: 9, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', fontSize: 11.5, lineHeight: 1.45 }}>
              <strong>Invited:</strong> {(published.recipientEmails || []).join(', ') || 'No invited addresses returned'} · recipients must sign in with one of these emails.
            </div>

            <div style={{ padding: 12, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>Private page · invited signed-in accounts only</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input readOnly value={liveTestUrl} style={{ flex: 1, height: 34, padding: '0 9px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 11.5, fontFamily: 'monospace' }} />
                <button type="button" onClick={() => { navigator.clipboard?.writeText(liveTestUrl); toast.success('URL copied'); }} style={{ height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Copy size={12} /> Copy
                </button>
                <a href={localHref} target="_blank" rel="noreferrer" style={{ height: 34, padding: '0 11px', borderRadius: 8, background: '#0b1220', color: '#ffffff', fontSize: 11.5, fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <ExternalLink size={12} /> Open
                </a>
              </div>

              <div style={{ fontSize: 11, fontWeight: 800, color: '#b45309', textTransform: 'uppercase', marginTop: 4 }}>Production Portal URL (`contacts.scraper.co.in`)</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input readOnly value={contactsUrl} style={{ flex: 1, height: 34, padding: '0 9px', borderRadius: 8, border: '1px solid #fde68a', background: '#fffbeb', fontSize: 11.5, fontFamily: 'monospace', color: '#92400e' }} />
                <button type="button" onClick={() => { navigator.clipboard?.writeText(contactsUrl); toast.success('contacts.scraper.co.in link copied'); }} style={{ height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #fde68a', background: '#fffbeb', color: '#b45309', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Copy size={12} /> Copy
                </button>
              </div>
              {currentOrigin.includes('localhost') && (
                <div style={{ fontSize: 11, color: '#64748b', lineHeight: 1.45 }}>
                  Note: Test right now via the Local URL above (`{currentOrigin}/contacts` showcases the public homepage). For external people to open live on internet directly from this PC, deploy to Firebase/Railway or bind a Cloudflare/ngrok domain in <a href="/share" style={{ color: '#0369a1' }}>Share Hub</a>.
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <a href={whatsAppHref} target="_blank" rel="noreferrer" style={{ flex: 1, height: 36, borderRadius: 9, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: 12, fontWeight: 750, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                <MessageSquare size={13} /> Send on WhatsApp
              </a>
              <a href={`/s/${encodeURIComponent(published.token)}?auto=sheets`} target="_blank" rel="noreferrer" style={{ flex: 1, height: 36, borderRadius: 9, background: '#047857', color: '#ffffff', fontSize: 12, fontWeight: 750, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                <FileSpreadsheet size={13} /> Open in Google Sheets
              </a>
              <a href="/contacts" target="_blank" rel="noreferrer" style={{ height: 36, padding: '0 12px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0b1220', fontSize: 12, fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Sparkles size={13} color="#d97706" /> Portal
              </a>
            </div>
          </div>
        )}

        <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#64748b' }}>
          <span>Powered by <strong>{BRAND_NAME}</strong></span>
          <a href={BRAND_URL} target="_blank" rel="noreferrer" style={{ color: '#b45309', fontWeight: 700, textDecoration: 'none' }}>{BRAND_URL}</a>
        </div>
      </div>
    </div>
  );
}
