import React from 'react';
import {
  Search, Sparkles, MapPin, Clock, Building2, CornerDownLeft, Zap
} from 'lucide-react';
import { FlagSphere } from '../ui/FlagChip';

const ICONS = {
  best: Search,
  correction: Sparkles,
  category: Building2,
  location: MapPin,
  district: MapPin,
  state: MapPin,
  recent: Clock
};

function Highlight({ text, query }) {
  const full = String(text || '');
  const q = String(query || '').trim();
  if (!q) return <>{full}</>;
  const at = full.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return <>{full}</>;
  return (
    <>
      {full.slice(0, at)}
      <mark className="os-row__mark">{full.slice(at, at + q.length)}</mark>
      {full.slice(at + q.length)}
    </>
  );
}

export default function SearchRow({
  item,
  index,
  active = false,
  typedQuery = '',
  onSelect,
  onHover
}) {
  if (!item) return null;
  const type = item.type || 'category';
  const Icon = ICONS[type] || Search;
  const flag = String(item.country || 'IN').toUpperCase();
  const instant = Number(item.cachedLeadCount) > 0;

  return (
    <button
      type="button"
      role="option"
      id={`os-opt-${index}`}
      aria-selected={active}
      className={`os-row${active ? ' is-active' : ''}`}
      onMouseEnter={() => onHover?.(index)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onSelect?.(item)}
      data-type={type}
    >
      <span className={`os-row__tile os-row__tile--${type}`} aria-hidden="true">
        <Icon size={15} />
      </span>

      <span className="os-row__copy">
        <span className="os-row__title">
          {type === 'correction' ? (
            <>
              <span className="os-row__didyou">Did you mean </span>
              <strong>{item.text}</strong>
            </>
          ) : (
            <Highlight text={item.text} query={typedQuery} />
          )}
        </span>
        {item.subtitle && <span className="os-row__sub">{item.subtitle}</span>}
      </span>

      <span className="os-row__meta">
        {instant && (
          <span className="os-row__badge os-row__badge--emerald">
            <Zap size={10} /> Instant
          </span>
        )}
        {type === 'best' && (
          <span className="os-row__hint">
            <CornerDownLeft size={12} /> Sweep
          </span>
        )}
        {(type === 'location' || type === 'district' || type === 'state') && (
          <span className="os-row__flag">
            <FlagSphere code={flag} size={14} />
            {flag}
          </span>
        )}
        {(type === 'category' || type === 'correction') && <FlagSphere code={flag} size={14} />}
        {type === 'recent' && <span className="os-row__badge">Recent</span>}
      </span>
    </button>
  );
}
