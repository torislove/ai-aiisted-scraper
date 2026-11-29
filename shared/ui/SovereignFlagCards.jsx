import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { COUNTRIES as CORE_5_COUNTRIES, flagOf } from '../data/countries';
import { API_URL } from '../utils/apiConfig';
import { FlagSphere } from './FlagChip';

/**
 * shared/ui/SovereignFlagCards.jsx
 * Futuristic 3D Liquid Glass rectangular country selector cards displayed below the hero search bar.
 */
export default function SovereignFlagCards({
  country = 'IN',
  onSelectCountry,
  disabled = false
}) {
  const [countries, setCountries] = useState(CORE_5_COUNTRIES);

  useEffect(() => {
    let alive = true;
    fetch(`${API_URL}/countries/active`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !Array.isArray(data?.countries) || data.countries.length === 0) return;
        const coreMap = new Map(CORE_5_COUNTRIES.map((c) => [c.code, c]));
        const synced = data.countries.map((c) => coreMap.get(c.code) || {
          code: c.code,
          name: c.name,
          flag: c.flag || flagOf(c.code),
          defaultCity: c.defaultCity || ''
        });
        setCountries(synced);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  return (
    <div
      role="group"
      aria-label="Active Sovereign Markets"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginTop: 10
      }}
    >
      {countries.map((c) => {
        const isSelected = c.code === country;
        const shortName = c.code === 'AE' ? 'UAE' : c.code === 'GB' ? 'UK' : c.code === 'US' ? 'USA' : c.name;
        return (
          <motion.button
            key={c.code}
            type="button"
            disabled={disabled}
            whileHover={{ y: -2, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => onSelectCountry?.(c)}
            className="lp-glass-pill-3d"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              minHeight: 38,
              padding: '6px 13px',
              borderRadius: 12,
              background: isSelected
                ? 'linear-gradient(145deg, #fffbeb 0%, #fef3c7 100%)'
                : 'linear-gradient(155deg, rgba(255, 255, 255, 0.96) 0%, rgba(255, 251, 242, 0.85) 100%)',
              border: isSelected
                ? '1.5px solid rgba(217, 119, 6, 0.72)'
                : '1px solid rgba(217, 119, 6, 0.24)',
              boxShadow: isSelected
                ? 'inset 0 1.5px 0 rgba(255,255,255,0.98), 0 8px 20px -6px rgba(217,119,6,0.28)'
                : 'inset 0 1.5px 0 rgba(255,255,255,0.96), 0 4px 12px -6px rgba(15,23,42,0.1)',
              color: isSelected ? '#78350f' : '#334155',
              fontSize: 12.5,
              fontWeight: isSelected ? 800 : 700,
              cursor: disabled ? 'not-allowed' : 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            <FlagSphere code={c.code} size={18} active={isSelected} />
            <span>{shortName}</span>
            {isSelected && <Check size={13} color="#b45309" strokeWidth={2.8} />}
          </motion.button>
        );
      })}
    </div>
  );
}
