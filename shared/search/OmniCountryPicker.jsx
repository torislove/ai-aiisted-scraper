import React, { useEffect, useRef, useState } from 'react';
import { Globe, ChevronDown } from 'lucide-react';
import { COUNTRIES as CORE_5_COUNTRIES, flagOf } from '../data/countries';
import { API_URL } from '../utils/apiConfig';
import { FlagSphere } from '../ui/FlagChip';

export default function OmniCountryPicker({
  country = 'IN',
  setCountry,
  disabled = false
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [countries, setCountries] = useState(CORE_5_COUNTRIES);
  const wrapRef = useRef(null);

  useEffect(() => {
    let mounted = true;
    const syncCountries = async () => {
      try {
        const res = await fetch(`${API_URL}/countries/active`);
        if (!res.ok) return;
        const json = await res.json();
        if (mounted && Array.isArray(json?.countries) && json.countries.length > 0) {
          const coreMap = new Map(CORE_5_COUNTRIES.map((c) => [c.code, c]));
          const merged = json.countries.map((c) => coreMap.get(c.code) || {
            code: c.code,
            name: c.name,
            flag: c.flag || flagOf(c.code),
            phone: `+${c.dialPrefix || ''}`,
            defaultCity: c.defaultCity || ''
          });
          setCountries(merged);
          if (typeof setCountry === 'function' && !merged.some((m) => m.code === country)) {
            setCountry(merged[0].code);
          }
        }
      } catch (_) { /* offline is fine */ }
    };
    syncCountries();
    window.addEventListener('focus', syncCountries);
    return () => {
      mounted = false;
      window.removeEventListener('focus', syncCountries);
    };
  }, [country, setCountry]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setIsOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  return (
    <div className="os-country-wrap" style={{ position: 'relative', flexShrink: 0 }} ref={wrapRef}>
      <button
        type="button"
        className="os-country"
        onClick={() => setIsOpen((p) => !p)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`Target market: ${country}`}
        title="Select target market"
      >
        <FlagSphere code={country} size={18} active />
        <span className="os-country__code">{country}</span>
        <ChevronDown size={13} className="os-country__chev" aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="os-country__menu" role="listbox" aria-label="Target markets">
          <div className="os-country__head">
            <Globe size={12} aria-hidden="true" /> {countries.length} markets
          </div>
          <div className="no-scrollbar" style={{ maxHeight: 280, overflowY: 'auto' }}>
            {countries.map((c) => {
              const selected = c.code === country;
              return (
                <button
                  key={c.code}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`os-country__opt${selected ? ' is-active' : ''}`}
                  onClick={() => { setCountry?.(c.code); setIsOpen(false); }}
                >
                  <span className="os-country__name">
                    <FlagSphere code={c.code} size={18} active={selected} />
                    <span>{c.name}</span>
                  </span>
                  <span className="os-country__code">{c.code}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
