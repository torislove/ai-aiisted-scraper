import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from '../ui/toast';
import { Tag, Copy, Check, Sparkles, ArrowRight } from 'lucide-react';
import { API_URL } from '../utils/apiConfig';

const MARKET_NAMES = { IN: 'India', US: 'US', GB: 'UK', AU: 'Australia', AE: 'UAE' };

export default function PromoTopBar({ country = 'IN' }) {
  const cc = String(country || 'IN').toUpperCase();
  const [promos, setPromos] = useState([]);
  const [offerBanner, setOfferBanner] = useState(null);
  const [freeQuota, setFreeQuota] = useState({ clientScrapes: 5, masterScrapes: 1 });
  const [codeInput, setCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`${API_URL}/public/promos?country=${encodeURIComponent(cc)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d?.ok) return;
        setPromos(Array.isArray(d.promos) ? d.promos : []);
        setOfferBanner(d.offerBanner || null);
        if (d.freeQuota) setFreeQuota(d.freeQuota);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [cc]);

  const featured = promos[0] || (offerBanner?.enabled && offerBanner?.couponCode ? {
    code: offerBanner.couponCode,
    headline: offerBanner.headline || `${offerBanner.discountPct}% Off`,
    discountPct: offerBanner.discountPct || 0
  } : null);

  const handleCopy = (code) => {
    navigator.clipboard?.writeText(code);
    setCodeInput(code);
    setCopiedCode(code);
    toast.success(`Promo ${code} copied & ready!`);
    setTimeout(() => setCopiedCode(''), 1500);
  };

  const handleRedeem = async (e) => {
    e.preventDefault();
    const target = (codeInput || featured?.code || '').trim().toUpperCase();
    if (!target || redeeming) return;
    setRedeeming(true);
    try {
      const raw = localStorage.getItem('scraper.session.v1') || sessionStorage.getItem('scraper.session.v1');
      const token = raw ? JSON.parse(raw)?.token : '';
      const res = await fetch(`${API_URL}/promo/redeem`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ code: target, country: cc })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Invalid promo code');
      try { sessionStorage.setItem('lp_active_promo', JSON.stringify(data)); } catch (_) {}
      const parts = [];
      if (data.discountPct > 0) parts.push(`${data.discountPct}% discount`);
      if (data.bonusClientScrapes > 0) parts.push(`+${data.bonusClientScrapes} Client scrape(s)`);
      if (data.bonusMasterScrapes > 0) parts.push(`+${data.bonusMasterScrapes} Master scrape(s)`);
      toast.success(`Promo ${data.code} active (${parts.join(' · ') || data.headline})`);
    } catch (err) {
      toast.error(err.message || 'Could not apply promo code');
    } finally {
      setRedeeming(false);
    }
  };

  return (
    <div style={{
      padding: '6px 12px',
      borderRadius: 11,
      background: 'linear-gradient(90deg, #fffbeb 0%, #f0fdf4 100%)',
      border: '1px solid #fde68a',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 8,
      fontSize: 11.5
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', minWidth: 0 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 850, color: '#92400e' }}>
          <Sparkles size={13} color="#d97706" /> Free Allowance: {freeQuota.clientScrapes ?? 5} Client Cities + {freeQuota.masterScrapes ?? 1} Master
        </span>
        {featured && (
          <>
            <span style={{ color: '#cbd5e1' }}>·</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#065f46', fontWeight: 750 }}>
              <Tag size={12} color="#059669" /> {MARKET_NAMES[cc] || cc}: {featured.headline}
            </span>
            <button
              type="button"
              onClick={() => handleCopy(featured.code)}
              style={{
                padding: '2px 7px', borderRadius: 6, border: '1px dashed #d97706',
                background: '#ffffff', color: '#b45309', fontFamily: 'monospace',
                fontWeight: 900, fontSize: 11, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4
              }}
            >
              {featured.code} {copiedCode === featured.code ? <Check size={10} color="#059669" /> : <Copy size={10} />}
            </button>
          </>
        )}
      </div>

      <form onSubmit={handleRedeem} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
          placeholder={featured ? featured.code : 'Promo code'}
          aria-label="Promo code"
          style={{ width: 102, height: 26, padding: '0 8px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 11, fontFamily: 'monospace', fontWeight: 700 }}
        />
        <button type="submit" disabled={redeeming} style={{ height: 26, padding: '0 9px', borderRadius: 7, border: 'none', background: '#0b1220', color: '#ffffff', fontSize: 11, fontWeight: 750, cursor: 'pointer' }}>
          {redeeming ? '…' : 'Apply'}
        </button>
        <Link to={`/pricing?country=${encodeURIComponent(cc)}`} style={{ fontSize: 11, fontWeight: 800, color: '#b45309', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
          Plans <ArrowRight size={11} />
        </Link>
      </form>
    </div>
  );
}
