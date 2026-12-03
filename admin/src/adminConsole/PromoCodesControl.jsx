import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Tag, Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { adminFetch } from '../apiConfig';

const PROMO_MARKETS = ['ALL', 'IN', 'US', 'GB', 'AU', 'AE'];

export default function PromoCodesControl({ pricing, setPricing, onReload }) {
  const [form, setForm] = useState({
    code: '',
    headline: '',
    country: 'ALL',
    discountPct: 20,
    bonusClientScrapes: 0,
    bonusMasterScrapes: 0,
    expiresAt: ''
  });
  const [busy, setBusy] = useState(false);

  const promos = Array.isArray(pricing?.promoCodes) ? pricing.promoCodes : [];

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!form.code.trim()) return toast.error('Enter a promo code');
    setBusy(true);
    try {
      const res = await adminFetch('/api/admin/promos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, active: true })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Could not create promo code');
      setPricing((prev) => ({ ...prev, promoCodes: data.promoCodes || prev?.promoCodes }));
      setForm({ code: '', headline: '', country: 'ALL', discountPct: 20, bonusClientScrapes: 0, bonusMasterScrapes: 0, expiresAt: '' });
      toast.success(`Promo ${data.promo?.code} published to search bar!`);
      onReload?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (promo) => {
    try {
      const res = await adminFetch('/api/admin/promos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...promo, active: promo.active === false })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Update failed');
      setPricing((prev) => ({ ...prev, promoCodes: data.promoCodes || prev?.promoCodes }));
      toast.success(`${promo.code} ${promo.active === false ? 'enabled' : 'paused'}`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDelete = async (promo) => {
    try {
      const res = await adminFetch(`/api/admin/promos/${encodeURIComponent(promo.id || promo.code)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Delete failed');
      setPricing((prev) => ({ ...prev, promoCodes: data.promoCodes || [] }));
      toast.success(`Deleted promo ${promo.code}`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <strong style={{ fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7, color: '#0f172a' }}>
          <Tag size={16} color="#059669" /> 5-Country Promo Codes &amp; Top-of-Search-Bar Offers ({promos.length})
        </strong>
        <span style={{ fontSize: 11.5, color: '#64748b' }}>Active promos appear live above the Search Bar in Client &amp; Master</span>
      </div>

      <form onSubmit={handleAdd} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8, alignItems: 'end' }}>
        <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
          Promo Code
          <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="INDIA30" required style={{ width: '100%', marginTop: 3, padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5, fontFamily: 'monospace', fontWeight: 700 }} />
        </label>
        <label style={{ fontSize: 11, fontWeight: 700, color: '#475569', gridColumn: 'span 2' }}>
          Headline on Search Bar
          <input value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} placeholder="30% Off + 2 Free Client Scrapes" required style={{ width: '100%', marginTop: 3, padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        </label>
        <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
          Country
          <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} style={{ width: '100%', marginTop: 3, padding: '8px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5, background: '#ffffff' }}>
            {PROMO_MARKETS.map((m) => <option key={m} value={m}>{m === 'ALL' ? 'All 5 Countries' : m}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
          Discount %
          <input type="number" min={0} max={95} value={form.discountPct} onChange={(e) => setForm({ ...form, discountPct: Number(e.target.value) })} style={{ width: '100%', marginTop: 3, padding: '8px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        </label>
        <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
          +Client Scrapes
          <input type="number" min={0} max={500} value={form.bonusClientScrapes} onChange={(e) => setForm({ ...form, bonusClientScrapes: Number(e.target.value) })} style={{ width: '100%', marginTop: 3, padding: '8px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        </label>
        <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
          +Master Scrapes
          <input type="number" min={0} max={100} value={form.bonusMasterScrapes} onChange={(e) => setForm({ ...form, bonusMasterScrapes: Number(e.target.value) })} style={{ width: '100%', marginTop: 3, padding: '8px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
        </label>
        <button type="submit" disabled={busy} style={{ height: 36, padding: '0 14px', borderRadius: 8, border: 'none', background: '#0b1220', color: '#ffffff', fontSize: 12.5, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
          <Plus size={14} /> {busy ? 'Adding…' : 'Publish Promo'}
        </button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
        {promos.map((p) => (
          <div key={p.id || p.code} style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid #e2e8f0', background: p.active === false ? '#f8fafc' : '#ecfdf5', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <code style={{ fontWeight: 900, fontSize: 12.5, color: '#0b1220' }}>{p.code}</code>
                <span style={{ fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 99, background: '#ffffff', border: '1px solid #cbd5e1' }}>{p.country || 'ALL'}</span>
                {p.discountPct > 0 && <span style={{ fontSize: 10, fontWeight: 800, color: '#b45309' }}>-{p.discountPct}%</span>}
                {(p.bonusClientScrapes > 0 || p.bonusMasterScrapes > 0) && (
                  <span style={{ fontSize: 10, fontWeight: 800, color: '#047857' }}>+{p.bonusClientScrapes || 0}C / +{p.bonusMasterScrapes || 0}M</span>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: '#334155', marginTop: 2 }}>{p.headline} · {p.usedCount || 0} uses</div>
            </div>
            <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
              <button type="button" onClick={() => handleToggle(p)} style={{ padding: '4px 8px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <CheckCircle2 size={11} color={p.active === false ? '#94a3b8' : '#059669'} /> {p.active === false ? 'Off' : 'Live'}
              </button>
              <button type="button" onClick={() => handleDelete(p)} title="Delete promo" style={{ padding: '4px 7px', borderRadius: 7, border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', cursor: 'pointer' }}>
                <Trash2 size={11} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
