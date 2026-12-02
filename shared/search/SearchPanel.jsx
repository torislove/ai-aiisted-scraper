import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, Sparkles } from 'lucide-react';
import SearchSection from './SearchSection';
import SearchFooter from './SearchFooter';

function SkeletonRows() {
  return (
    <div className="os-skel" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div className="os-skel__row" key={i}>
          <span className="os-skel__tile" />
          <span className="os-skel__copy">
            <span className="os-skel__line" style={{ width: `${64 - i * 9}%` }} />
            <span className="os-skel__line os-skel__line--short" style={{ width: `${36 - i * 5}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

export default function SearchPanel({
  open = false,
  dark = false,
  anchorRef,
  groups = [],
  flatItems = [],
  activeIndex = -1,
  typedQuery = '',
  loading = false,
  error = '',
  isRecentMode = false,
  popular = [],
  onSelect,
  onHover,
  onClose,
  onClearRecents,
  onPickPopular
}) {
  const panelRef = useRef(null);
  const [rect, setRect] = useState(null);

  useLayoutEffect(() => {
    if (!open || !anchorRef?.current) return undefined;
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const r = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.max(340, Math.min(Math.max(r.width, 440), vw - 24));
      const left = Math.min(Math.max(12, r.left), Math.max(12, vw - 12 - width));
      const top = Math.min(r.bottom + 8, vh - 120);
      const maxHeight = Math.max(200, Math.min(384, vh - top - 16));
      setRect({ left, top, width, maxHeight });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    let ro = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(update);
      ro.observe(anchorRef.current);
    }
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      ro?.disconnect();
    };
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target)) return;
      if (anchorRef?.current?.contains(e.target)) return;
      onClose?.();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open, onClose, anchorRef]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = document.getElementById(`os-opt-${activeIndex}`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  if (!open || typeof document === 'undefined') return null;

  const count = flatItems.length;
  const showEmpty = !loading && !error && count === 0;
  let cursor = 0;

  return createPortal(
    <div
      ref={panelRef}
      id="os-listbox"
      role="listbox"
      aria-label="Search suggestions"
      aria-busy={loading}
      className={`os-panel${dark ? ' os-panel--dark' : ''}`}
      style={rect ? { left: rect.left, top: rect.top, width: rect.width } : undefined}
    >
      <div className="os-panel__head">
        <span className="os-panel__label">
          {isRecentMode ? <Sparkles size={12} /> : <Search size={12} />}
          {isRecentMode ? 'Popular & recent' : 'Suggestions'}
        </span>
        <span className="os-panel__right">
          {isRecentMode && onClearRecents && (
            <button type="button" className="os-link" onClick={onClearRecents}>Clear recents</button>
          )}
          {!isRecentMode && count > 0 && <span className="os-panel__count">{count}</span>}
        </span>
      </div>

      <div className="os-panel__body" style={{ maxHeight: rect ? rect.maxHeight : 384 }}>
        {loading && count === 0 && <SkeletonRows />}
        {error && <div className="os-state os-state--error" role="status">{error}</div>}

        {!(loading && count === 0) && groups.map((group) => {
          const start = cursor;
          cursor += group.items.length;
          return (
            <SearchSection
              key={group.id}
              group={group}
              startIndex={start}
              activeIndex={activeIndex}
              typedQuery={typedQuery}
              onSelect={onSelect}
              onHover={onHover}
            />
          );
        })}

        {showEmpty && (
          <div className="os-state">
            <span className="os-state__title">No matches yet</span>
            <span className="os-state__body">
              Try a category and city, for example “dental clinics in Pune”.
            </span>
          </div>
        )}

        {isRecentMode && popular.length > 0 && (
          <div className="os-popular">
            <span className="os-popular__label">Popular searches</span>
            <div className="os-popular__chips">
              {popular.map((p) => (
                <button
                  key={`${p.q}-${p.c}`}
                  type="button"
                  className="os-chip"
                  onClick={() => onPickPopular?.(p)}
                >
                  {p.q} <span>in {p.c}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <SearchFooter count={count} />
    </div>,
    document.body
  );
}
