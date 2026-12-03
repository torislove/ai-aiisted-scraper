import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Save, Tag, Cpu } from 'lucide-react';
import { adminFetch } from '../apiConfig';

const MARKETS = ['IN', 'US', 'GB', 'AU', 'AE'];

export default function PricingControlPanel() {
  const [pricing, setPricing] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/site-config');
      const data = await res.json();
      if (data?.ok && data.config?.pricing) setPricing(data.config.pricing);
    } catch (_) {}
  }, []);

  useEffect(() => { load(); }, [load]);

  const updateOffer = (key, val) => {
    setPricing((prev) => ({ ...prev, offerBanner: { ...(prev?.offerBanner || {}), [key]: val } }));
  };

  const updatePlanPrice = (planIdx, country, val) => {
    setPricing((prev) => {
      const plans = [...(prev?.plans || [])];
      const pl = { ...plans[planIdx], prices: { ...(plans[planIdx].prices || {}), [country]: Number(val) || 0 } };
      plans[planIdx] = pl;
      return { ...prev, plans };
    });
  };

  const updatePlanPolicy = (planIdx, key, val) => {
    setPricing((prev) => {
      const plans = [...(prev?.plans || [])];
      const pl = { ...plans[planIdx], extensionPolicy: { ...(plans[planIdx].extensionPolicy || {}), [key]: val } };
      plans[planIdx] = pl;
      return { ...prev, plans };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/pricing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pricing)
      });
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || 'Could not save pricing');
      toast.success('Pricing, offers & extension lane policies updated live!');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!pricing) return <div style={{ padding: 24, color: '#64748b' }}>Loading pricing configuration...</div>;
  const offer = pricing.offerBanner || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <strong style={{ fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7, color: '#0f172a' }}>
            <Tag size={16} color="#d97706" /> Global Offer, Strict Billing &amp; Discount Banner
          </strong>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 750, color: pricing.strictQuotaMode ? '#b91c1c' : '#047857' }}>
              <input
                type="checkbox"
                checked={Boolean(pricing.strictQuotaMode)}
                onChange={(e) => setPricing((prev) => ({ ...prev, strictQuotaMode: e.target.checked }))}
              />
              Strict Per-Scrape Billing Enforcement
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 750 }}>
              <input type="checkbox" checked={Boolean(offer.enabled)} onChange={(e) => updateOffer('enabled', e.target.checked)} />
              Offer Banner Active on /pricing
            </label>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          <input value={offer.headline || ''} onChange={(e) => updateOffer('headline', e.target.value)} placeholder="Offer headline (e.g., Launch Week 30% Off)" style={{ padding: '9px 11px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 13 }} />
          <input type="number" min={0} max={90} value={offer.discountPct || 0} onChange={(e) => updateOffer('discountPct', Number(e.target.value))} placeholder="Discount %" style={{ padding: '9px 11px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 13 }} />
          <input value={offer.couponCode || ''} onChange={(e) => updateOffer('couponCode', e.target.value)} placeholder="Coupon Code (LAUNCH30)" style={{ padding: '9px 11px', borderRadius: 9, border: '1px solid #cbd5e1', fontSize: 13 }} />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 14 }}>
        {(pricing.plans || []).map((plan, idx) => (
          <div key={plan.id} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15, color: '#0f172a' }}>{plan.name}</strong>
              <span style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>{plan.cadence}</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
              {MARKETS.map((cc) => (
                <label key={cc} style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 10.5, fontWeight: 800, color: '#475569' }}>
                  {cc}
                  <input
                    type="number"
                    min={0}
                    value={plan.prices?.[cc] ?? 0}
                    onChange={(e) => updatePlanPrice(idx, cc, e.target.value)}
                    style={{ width: '100%', padding: '6px 6px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: 12 }}
                  />
                </label>
              ))}
            </div>

            <div style={{ paddingTop: 8, borderTop: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, color: '#047857' }}>
                <Cpu size={13} /> Max Lanes:
                <input
                  type="number"
                  min={0}
                  max={32}
                  value={plan.extensionPolicy?.maxLanes ?? 8}
                  onChange={(e) => updatePlanPolicy(idx, 'maxLanes', Number(e.target.value))}
                  style={{ width: 54, padding: '4px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700 }}>
                <input type="checkbox" checked={Boolean(plan.extensionPolicy?.allowMaster)} onChange={(e) => updatePlanPolicy(idx, 'allowMaster', e.target.checked)} />
                Master Allowed
              </label>
            </div>
          </div>
        ))}
      </div>

      <div>
        <button type="button" onClick={handleSave} disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '11px 20px', borderRadius: 11, border: 'none', background: '#059669', color: '#ffffff', fontWeight: 800, fontSize: 13.5, cursor: 'pointer' }}>
          <Save size={15} /> {saving ? 'Saving...' : 'Save Pricing, Offers & Extension Policies'}
        </button>
      </div>
    </div>
  );
}
