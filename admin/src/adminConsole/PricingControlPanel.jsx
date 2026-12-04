import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Save, Tag, Cpu, Sparkles } from 'lucide-react';
import { adminFetch } from '../apiConfig';
import PromoCodesControl from './PromoCodesControl';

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

  const updateFreeQuota = (key, val) => {
    setPricing((prev) => ({
      ...prev,
      freeQuota: { clientScrapes: 5, masterScrapes: 1, ...(prev?.freeQuota || {}), [key]: Math.max(0, Number(val) || 0) }
    }));
  };

  const updateCollectionPrice = (collectionKey, idx, country, val) => {
    setPricing((prev) => {
      const list = [...(prev?.[collectionKey] || [])];
      list[idx] = { ...list[idx], prices: { ...(list[idx].prices || {}), [country]: Math.max(0, Number(val) || 0) } };
      return { ...prev, [collectionKey]: list };
    });
  };

  const updateCollectionField = (collectionKey, idx, field, val) => {
    setPricing((prev) => {
      const list = [...(prev?.[collectionKey] || [])];
      list[idx] = { ...list[idx], [field]: val };
      return { ...prev, [collectionKey]: list };
    });
  };

  const updatePlanPolicy = (planIdx, key, val) => {
    setPricing((prev) => {
      const plans = [...(prev?.plans || [])];
      plans[planIdx] = { ...plans[planIdx], extensionPolicy: { ...(plans[planIdx].extensionPolicy || {}), [key]: val } };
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
      setPricing(data.pricing);
      toast.success('All 5-country prices, free quotas & promos saved live!');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!pricing) return <div style={{ padding: 24, color: '#64748b' }}>Loading pricing configuration...</div>;
  const offer = pricing.offerBanner || {};
  const fq = pricing.freeQuota || { clientScrapes: 5, masterScrapes: 1 };

  const renderPriceSection = (title, collectionKey, items) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <strong style={{ fontSize: 13.5, color: '#0f172a' }}>{title}</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 12 }}>
        {(items || []).map((item, idx) => (
          <div key={item.id} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <input
                value={item.name || ''}
                onChange={(e) => updateCollectionField(collectionKey, idx, 'name', e.target.value)}
                style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', border: '1px solid transparent', background: 'transparent', padding: 0, flex: 1 }}
              />
              {collectionKey === 'plans' ? (
                <label style={{ fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input type="checkbox" checked={item.active !== false} onChange={(e) => updateCollectionField('plans', idx, 'active', e.target.checked)} />
                  Active
                </label>
              ) : (
                <label style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Scrapes:
                  <input type="number" min={1} value={item.scrapes || 5} onChange={(e) => updateCollectionField(collectionKey, idx, 'scrapes', Number(e.target.value))} style={{ width: 52, padding: '3px 5px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11.5 }} />
                </label>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
              {MARKETS.map((cc) => (
                <label key={cc} style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 10.5, fontWeight: 800, color: '#475569' }}>
                  {cc}
                  <input
                    type="number"
                    min={0}
                    value={item.prices?.[cc] ?? 0}
                    onChange={(e) => updateCollectionPrice(collectionKey, idx, cc, e.target.value)}
                    style={{ width: '100%', padding: '6px 6px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: 12 }}
                  />
                </label>
              ))}
            </div>

            {collectionKey === 'plans' && (
              <div style={{ paddingTop: 7, borderTop: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 11.5 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, color: '#047857' }}>
                  <Cpu size={13} /> Max Lanes:
                  <input type="number" min={0} max={32} value={item.extensionPolicy?.maxLanes ?? 8} onChange={(e) => updatePlanPolicy(idx, 'maxLanes', Number(e.target.value))} style={{ width: 50, padding: '3px 5px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11.5 }} />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700 }}>
                  <input type="checkbox" checked={Boolean(item.extensionPolicy?.allowMaster)} onChange={(e) => updatePlanPolicy(idx, 'allowMaster', e.target.checked)} />
                  Master Allowed
                </label>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Free Quota & Strict Billing Controls */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <strong style={{ fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7, color: '#0f172a' }}>
            <Sparkles size={16} color="#d97706" /> Strict Free Allowance (No 15-Day Trial) &amp; Offer Banner
          </strong>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 750, color: pricing.strictQuotaMode !== false ? '#b91c1c' : '#047857' }}>
              <input type="checkbox" checked={pricing.strictQuotaMode !== false} onChange={(e) => setPricing((prev) => ({ ...prev, strictQuotaMode: e.target.checked }))} />
              Strict Billing Enforcement
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 750, color: pricing.paidPlansComingSoon !== false ? '#b45309' : '#475569' }}>
              <input type="checkbox" checked={pricing.paidPlansComingSoon !== false} onChange={(e) => setPricing((prev) => ({ ...prev, paidPlansComingSoon: e.target.checked }))} />
              Paid Plans Coming Soon
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 750 }}>
              <input type="checkbox" checked={Boolean(offer.enabled)} onChange={(e) => updateOffer('enabled', e.target.checked)} />
              Top Banner Active
            </label>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
          <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
            Free Client City Scrapes
            <input type="number" min={0} max={100} value={fq.clientScrapes ?? 5} onChange={(e) => updateFreeQuota('clientScrapes', e.target.value)} style={{ width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
          </label>
          <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
            Free Master Scrapes
            <input type="number" min={0} max={50} value={fq.masterScrapes ?? 1} onChange={(e) => updateFreeQuota('masterScrapes', e.target.value)} style={{ width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
          </label>
          <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
            Banner Headline
            <input value={offer.headline || ''} onChange={(e) => updateOffer('headline', e.target.value)} placeholder="Save 20% across 5 Countries" style={{ width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
          </label>
          <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
            Banner Coupon &amp; % Off
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <input value={offer.couponCode || ''} onChange={(e) => updateOffer('couponCode', e.target.value)} placeholder="WELCOME20" style={{ flex: 1, padding: '8px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
              <input type="number" min={0} max={90} value={offer.discountPct || 0} onChange={(e) => updateOffer('discountPct', Number(e.target.value))} style={{ width: 64, padding: '8px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            </div>
          </label>
        </div>
      </div>

      {/* Promo Codes Manager */}
      <PromoCodesControl pricing={pricing} setPricing={setPricing} onReload={load} />

      {/* Full Price Editors (Increase or Decrease every tier across IN, US, GB, AU, AE) */}
      {renderPriceSection('Subscription Plans (IN · US · GB · AU · AE)', 'plans', pricing.plans)}
      {renderPriceSection('Time Passes (1h / 5h / 1w)', 'timePasses', pricing.timePasses)}
      {renderPriceSection('Pay-Per-Scrape Packs (Never Expire)', 'payPerScrapePacks', pricing.payPerScrapePacks)}
      {renderPriceSection('Developer API v1 Plans', 'apiPlans', pricing.apiPlans)}

      <div>
        <button type="button" onClick={handleSave} disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '12px 22px', borderRadius: 11, border: 'none', background: '#059669', color: '#ffffff', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>
          <Save size={15} /> {saving ? 'Saving All Pricing...' : 'Save All 5-Country Pricing & Controls Live'}
        </button>
      </div>
    </div>
  );
}
