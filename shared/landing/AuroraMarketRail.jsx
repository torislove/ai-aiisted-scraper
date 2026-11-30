import React from 'react';
import { Check, Globe2 } from 'lucide-react';
import { COUNTRIES } from '../data/countries';
import { FlagSphere } from '../ui/FlagChip';

const SHORT = {
  IN: 'India',
  US: 'United States',
  GB: 'United Kingdom',
  AU: 'Australia',
  AE: 'UAE'
};

const COMPACT = {
  IN: 'India',
  US: 'USA',
  GB: 'UK',
  AU: 'Australia',
  AE: 'UAE'
};

export default function AuroraMarketRail({ country = 'IN', setCountry, disabled = false }) {
  return (
    <div className="amr" aria-label="Five sovereign markets">
      <div className="amr__grid" role="group">
        {COUNTRIES.map((c) => {
          const active = c.code === country;
          return (
            <button
              key={c.code}
              type="button"
              className={`amr__card${active ? ' is-active' : ''}`}
              onClick={() => setCountry?.(c.code)}
              disabled={disabled}
              aria-pressed={active}
              title={`${SHORT[c.code] || c.name} — ${c.code}`}
            >
              <span className="amr__flag">
                <FlagSphere code={c.code} size={22} active={active} />
              </span>
              <span className="amr__copy">
                <b className="amr__name">{SHORT[c.code] || c.name}</b>
                <b className="amr__name amr__name--compact">{COMPACT[c.code] || c.code}</b>
                <small>{c.code}</small>
              </span>
              {active && <Check className="amr__check" size={12} strokeWidth={3} />}
            </button>
          );
        })}
      </div>

      <div className="amr__note">
        <Globe2 size={12} />
        Live in 5 sovereign markets · more markets unlock from the Admin panel
      </div>
    </div>
  );
}
