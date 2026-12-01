import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { BellRing, Plus, Trash2, Send, RefreshCw } from 'lucide-react';
import { adminFetch } from '../apiConfig';

const EMPTY_FORM = {
  title: '',
  message: '',
  badgeText: 'LIMITED OFFER',
  ctaLabel: 'Explore Pricing',
  ctaUrl: '/pricing',
  format: 'modal',
  theme: 'emerald',
  edition: 'all',
  targetPages: 'all',
  delaySec: 2,
  frequency: 'session'
};

const DESIGNER_PRESETS = [
  {
    name: 'Flash Offer',
    data: { title: 'Launch Week: 30% Off Pro & Enterprise', message: 'Unlock up to 16 User-RAM lanes across all 5 markets.', badgeText: 'FLASH SALE', ctaLabel: 'Claim Offer', ctaUrl: '/pricing', format: 'modal', theme: 'amber', targetPages: '/, /pricing', delaySec: 2 }
  },
  {
    name: 'Smart Extension Prompt',
    data: { title: 'Install Your Browser Accelerator', message: 'Auto-hides if already installed! Routes directly to Edge or Firefox store.', badgeText: 'AUTO-DETECT', ctaLabel: 'Install Extension', ctaUrl: 'auto-extension', format: 'slidein', theme: 'emerald', targetPages: '/, /command', delaySec: 3 }
  },
  {
    name: 'Developer API Beta',
    data: { title: 'Scraper REST & SSE API v1 Live', message: 'Integrate verified B2B leads straight into your CRM or n8n workflows.', badgeText: 'API v1', ctaLabel: 'Read API Docs', ctaUrl: '/api-docs', format: 'sticky', theme: 'ocean', targetPages: 'all', delaySec: 1 }
  },
  {
    name: 'Premium Server Access',
    data: { title: 'Skip Extensions — Dedicated Server RAM Speed', message: 'Upgrade to Premium Server Access for zero-queue priority compute on any device without installing an extension.', badgeText: 'VIP SERVER', ctaLabel: 'Unlock Priority Server', ctaUrl: '/pricing', format: 'modal', theme: 'emerald', targetPages: '/, /command', delaySec: 2 }
  },
  {
    name: 'Urgent Notice',
    data: { title: 'Scheduled Maintenance Window', message: 'No active leads are lost — all folders stay safe in the vault.', badgeText: 'STATUS', ctaLabel: 'Got It', ctaUrl: '', format: 'sticky', theme: 'midnight', targetPages: 'all', delaySec: 0 }
  }
];

export default function PopupsControlPanel() {
  const [popups, setPopups] = useState([]);
  const [liveVisitors, setLiveVisitors] = useState(0);
  const [form, setForm] = useState(EMPTY_FORM);
  const [pushForm, setPushForm] = useState({ title: '', message: '', badgeText: 'FLASH ALERT', ctaLabel: 'View Now', ctaUrl: '/pricing', format: 'modal', theme: 'amber', edition: 'all' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/popups');
      const data = await res.json();
      if (data?.ok) {
        setPopups(Array.isArray(data.popups) ? data.popups : []);
        setLiveVisitors(Number(data.liveVisitors || 0));
      }
    } catch (_) {}
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return toast.error('Title is required');
    setBusy(true);
    try {
      const targetPages = form.targetPages.split(',').map((s) => s.trim()).filter(Boolean);
      const res = await adminFetch('/api/admin/popups/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, targetPages: targetPages.length ? targetPages : ['all'], enabled: true })
      });
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || 'Save failed');
      toast.success('Popup published live!');
      setForm(EMPTY_FORM);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const togglePopup = async (popup) => {
    await adminFetch(`/api/admin/popups/custom/${popup.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...popup, enabled: !popup.enabled })
    });
    toast.success(popup.enabled ? 'Popup paused' : 'Popup activated');
    load();
  };

  const removePopup = async (id) => {
    await adminFetch(`/api/admin/popups/custom/${id}`, { method: 'DELETE' });
    toast.success('Popup deleted');
    load();
  };

  const handlePushNow = async (e) => {
    e.preventDefault();
    if (!pushForm.title.trim()) return toast.error('Enter an alert headline first');
    setBusy(true);
    try {
      const res = await adminFetch('/api/admin/popups/push-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pushForm)
      });
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || 'Push failed');
      toast.success(`Immediate popup pushed live to ${data.deliveredTo || 0} connected tab(s)!`);
      setPushForm({ ...pushForm, title: '', message: '' });
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 18 }}>
      {/* Immediate Live Push Broadcaster */}
      <form onSubmit={handlePushNow} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7, color: '#0f172a' }}>
            <BellRing size={16} color="#e11d48" /> Push Immediate Popup Now
          </strong>
          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857' }}>
            {liveVisitors} Live Tabs
          </span>
        </div>
        <input required value={pushForm.title} onChange={(e) => setPushForm({ ...pushForm, title: e.target.value })} placeholder="Flash offer or urgent announcement headline..." style={{ padding: '9px 11px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 13 }} />
        <textarea rows={2} value={pushForm.message} onChange={(e) => setPushForm({ ...pushForm, message: e.target.value })} placeholder="Message body shown immediately to active users..." style={{ padding: '9px 11px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 13 }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <select value={pushForm.format} onChange={(e) => setPushForm({ ...pushForm, format: e.target.value })} style={{ padding: '8px 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12.5 }}>
            <option value="modal">Center Modal</option>
            <option value="sticky">Bottom Sticky Bar</option>
            <option value="slidein">Corner Slide-In</option>
          </select>
          <select value={pushForm.edition} onChange={(e) => setPushForm({ ...pushForm, edition: e.target.value })} style={{ padding: '8px 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12.5 }}>
            <option value="all">Client + Master</option>
            <option value="client">Client Only</option>
            <option value="master">Master Only</option>
          </select>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <input value={pushForm.ctaLabel} onChange={(e) => setPushForm({ ...pushForm, ctaLabel: e.target.value })} placeholder="Button text" style={{ padding: '8px 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
          <input value={pushForm.ctaUrl} onChange={(e) => setPushForm({ ...pushForm, ctaUrl: e.target.value })} placeholder="/pricing or URL" style={{ padding: '8px 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        </div>
        <button type="submit" disabled={busy} style={{ marginTop: 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '10px 14px', borderRadius: 10, border: 'none', background: '#e11d48', color: '#ffffff', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>
          <Send size={14} /> Broadcast Live Popup Now
        </button>
      </form>

      {/* Create Scheduled / Targeted Popup */}
      <form onSubmit={handleCreate} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7, color: '#0f172a' }}>
          <Plus size={16} color="#059669" /> Design Persistent Popup / Offer
        </strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {DESIGNER_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => setForm({ ...EMPTY_FORM, ...preset.data })}
              style={{ padding: '4px 9px', borderRadius: 999, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontSize: 11, fontWeight: 750, cursor: 'pointer' }}
            >
              + {preset.name}
            </button>
          ))}
        </div>
        <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Popup title..." style={{ padding: '9px 11px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 13 }} />
        <textarea rows={2} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Popup message..." style={{ padding: '9px 11px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 13 }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
          <select value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })} style={{ padding: '8px 9px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12 }}>
            <option value="modal">Modal</option>
            <option value="sticky">Sticky Bar</option>
            <option value="slidein">Slide-In</option>
            <option value="widget">Widget</option>
          </select>
          <select value={form.theme} onChange={(e) => setForm({ ...form, theme: e.target.value })} style={{ padding: '8px 9px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12 }}>
            <option value="emerald">Emerald</option>
            <option value="amber">Amber Gold</option>
            <option value="ocean">Ocean Blue</option>
            <option value="midnight">Midnight</option>
            <option value="clean">Clean Light</option>
          </select>
          <input type="number" min={0} max={60} value={form.delaySec} onChange={(e) => setForm({ ...form, delaySec: Number(e.target.value) })} placeholder="Delay (s)" style={{ padding: '8px 9px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12 }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <input value={form.targetPages} onChange={(e) => setForm({ ...form, targetPages: e.target.value })} placeholder="Target pages: all or /, /pricing" style={{ padding: '8px 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12 }} />
          <input value={form.ctaUrl} onChange={(e) => setForm({ ...form, ctaUrl: e.target.value })} placeholder="CTA URL (/pricing)" style={{ padding: '8px 10px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 12 }} />
        </div>
        <button type="submit" disabled={busy} style={{ marginTop: 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '10px 14px', borderRadius: 10, border: 'none', background: '#059669', color: '#ffffff', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>
          <Plus size={14} /> Save &amp; Activate Popup
        </button>
      </form>

      {/* Active Popups List */}
      <div style={{ gridColumn: '1 / -1', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <strong style={{ fontSize: 15, color: '#0f172a' }}>Configured Popups ({popups.length})</strong>
          <button type="button" onClick={load} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 12, cursor: 'pointer' }}>
            <RefreshCw size={12} /> Refresh
          </button>
        </div>
        {popups.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: '#64748b', fontSize: 13 }}>No active scheduled popups. Create one above or use Push Immediate Popup Now.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {popups.map((p) => (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', borderRadius: 11, background: '#f8fafc', border: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 13.5, color: '#0f172a' }}>{p.title}</div>
                  <div style={{ fontSize: 11.5, color: '#64748b' }}>
                    {p.format} · {p.theme} · {p.edition} · pages: {(p.targetPages || ['all']).join(', ')} · delay {p.delaySec || 0}s
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" onClick={() => togglePopup(p)} style={{ padding: '5px 10px', borderRadius: 8, border: 'none', background: p.enabled ? '#ecfdf5' : '#f1f5f9', color: p.enabled ? '#047857' : '#64748b', fontWeight: 800, fontSize: 11.5, cursor: 'pointer' }}>
                    {p.enabled ? 'Active' : 'Paused'}
                  </button>
                  <button type="button" onClick={() => removePopup(p.id)} style={{ padding: '5px 9px', borderRadius: 8, border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', cursor: 'pointer' }} aria-label="Delete popup">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
