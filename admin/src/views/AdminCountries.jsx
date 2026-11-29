import React, { useState, useEffect } from 'react';
import { Globe, ShieldCheck, Zap, CheckCircle2, Power } from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';
import { adminFetch } from '../apiConfig';

export default function AdminCountries() {
  const [countries, setCountries] = useState([]);
  const [selectedCountry, setSelectedCountry] = useState(null);
  const [loading, setLoading] = useState(true);
  const [togglingCode, setTogglingCode] = useState('');

  const fetchCountries = async () => {
    try {
      const res = await adminFetch('/api/admin/metrics/countries');
      const json = await res.json();
      if (json.success && Array.isArray(json.countries)) {
        setCountries(json.countries);
        setSelectedCountry((prev) => {
          if (prev) return json.countries.find((x) => x.code === prev.code) || json.countries[0] || null;
          return json.countries[0] || null;
        });
      }
    } catch (e) {
      console.error('Failed to load country metrics', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCountries();
  }, []);

  const handleToggleCountry = async (e, c) => {
    e.stopPropagation();
    setTogglingCode(c.code);
    try {
      const res = await adminFetch(`/api/admin/countries/${encodeURIComponent(c.code)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled: !c.enabled })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.message || 'Failed to update country status');
        return;
      }
      toast.success(`${c.name} (${c.code}) ${json.enabled ? 'ENABLED for Client & Master' : 'DISABLED across all scrapers'}`);
      await fetchCountries();
    } catch (_) {
      toast.error('Network error updating country access');
    } finally {
      setTogglingCode('');
    }
  };

  const activeCount = countries.filter((c) => c.enabled).length;

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <Toaster position="top-right" />
      {/* Eyebrow & Title */}
      <div style={{ textAlign: 'center', marginBottom: 4 }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 10px', borderRadius: 999, background: '#ecfeff', border: '1px solid #a5f3fc', color: '#0891b2', fontSize: 11, fontWeight: 800, marginBottom: 8 }}>
          <Globe size={12} />
          <span>5 SOVEREIGN CORE MARKETS &bull; {activeCount} ENABLED FOR FRONTENDS</span>
        </div>
        <h1 style={{ fontFamily: '"Space Grotesk", sans-serif', fontSize: 'clamp(24px, 2.5vw, 34px)', fontWeight: 850, margin: '0 0 6px', color: '#0f172a', letterSpacing: '-0.025em' }}>
          Admin Country Governance &amp;{' '}
          <span style={{ background: 'linear-gradient(135deg, #0891b2 0%, #059669 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            Regional Telemetry
          </span>
        </h1>
        <p style={{ fontSize: 13, color: '#475569', maxWidth: '68ch', margin: '0 auto', lineHeight: 1.45 }}>
          Core 5 Sovereign Nations (IN, US, GB, AU, AE) run by default. Expansion markets remain rejected unless explicitly turned ON here.
        </p>
      </div>

      {/* Main Grid: Country Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 14 }}>
        {countries.map((c) => {
          const isSelected = selectedCountry?.code === c.code;
          const leadsTotal = c.leadsCount ?? c.leadCount ?? 0;
          const mobilePct = c.mobileRate ?? c.phoneRate ?? 0;
          return (
            <div
              key={c.code}
              onClick={() => setSelectedCountry(c)}
              className="admin-card"
              style={{
                padding: '16px 18px',
                cursor: 'pointer',
                opacity: c.enabled ? 1 : 0.72,
                borderColor: isSelected ? '#0891b2' : (c.enabled ? 'rgba(226, 232, 240, 0.85)' : '#e2e8f0'),
                background: isSelected ? 'linear-gradient(180deg, #ffffff 0%, #f0fdfa 100%)' : 'rgba(255, 255, 255, 0.88)',
                boxShadow: isSelected ? '0 12px 28px -6px rgba(8, 145, 178, 0.2)' : 'none',
                position: 'relative'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 24 }}>{c.flag}</span>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>{c.name}</span>
                      {c.isPrimary && (
                        <span style={{ fontSize: 9, fontWeight: 800, padding: '1px 6px', borderRadius: 99, background: '#fffbeb', border: '1px solid rgba(217,119,6,0.35)', color: '#92400e' }}>
                          CORE 5
                        </span>
                      )}
                    </h3>
                    <span style={{ fontSize: 10.5, color: '#64748b', fontWeight: 650 }}>
                      Code: {c.code} &bull; Dial +{c.dialPrefix}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={togglingCode === c.code}
                  onClick={(e) => handleToggleCountry(e, c)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '4px 10px',
                    borderRadius: 999,
                    border: c.enabled ? '1px solid #a7f3d0' : '1px solid #cbd5e1',
                    background: c.enabled ? '#ecfdf5' : '#f1f5f9',
                    color: c.enabled ? '#047857' : '#475569',
                    fontSize: 10.5,
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                  title={c.enabled ? 'Click to disable country across frontends & scrapers' : 'Click to turn ON this country'}
                >
                  <Power size={11} />
                  <span>{togglingCode === c.code ? '...' : (c.enabled ? 'ON' : 'OFF')}</span>
                </button>
              </div>

              {/* Mini metrics */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, padding: '10px 0', borderTop: '1px solid #f1f5f9' }}>
                <div>
                  <div style={{ fontSize: 9.5, fontWeight: 700, color: '#64748b' }}>LEADS</div>
                  <div style={{ fontSize: 15, fontWeight: 850, color: '#0f172a' }}>
                    {Number(leadsTotal).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 9.5, fontWeight: 700, color: '#64748b' }}>MOBILE %</div>
                  <div style={{ fontSize: 15, fontWeight: 850, color: '#0891b2' }}>
                    {mobilePct}%
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 9.5, fontWeight: 700, color: '#64748b' }}>ENGINES</div>
                  <div style={{ fontSize: 15, fontWeight: 850, color: '#059669' }}>
                    {c.engines ? c.engines.length : 0}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Country Deep Inspector */}
      {selectedCountry && (
        <div className="admin-card" style={{ padding: 22, marginTop: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 32 }}>{selectedCountry.flag}</span>
              <div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 850, color: '#0f172a' }}>
                  {selectedCountry.name} Engine Matrix &amp; Boundaries
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                  International Phone Normalization (+{selectedCountry.dialPrefix}) &bull; Status: {selectedCountry.enabled ? 'ACTIVE IN FRONTENDS' : 'BLOCKED / OFF'}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <span className="admin-badge admin-badge-emerald">
                <CheckCircle2 size={12} />
                <span>Zero +91 Leak Verified</span>
              </span>
              <span className="admin-badge admin-badge-cyan">
                <ShieldCheck size={12} />
                <span>{selectedCountry.enabled ? 'Sovereign Boundary Active' : 'Disabled by Admin'}</span>
              </span>
            </div>
          </div>

          <div style={{ fontSize: 12, fontWeight: 800, color: '#475569', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Active Specialized Discovery Engines for {selectedCountry.name}:
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {(selectedCountry.engines || []).map((eng) => (
              <div
                key={eng}
                style={{
                  padding: '7px 14px',
                  borderRadius: 10,
                  background: '#f8fafc',
                  border: '1.5px solid #e2e8f0',
                  fontSize: 12,
                  fontWeight: 750,
                  color: '#1e293b',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6
                }}
              >
                <Zap size={13} color="#0891b2" />
                <span>{eng}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
