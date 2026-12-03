import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Search, X, Play, Sparkles } from 'lucide-react';
import OmniCountryPicker from './OmniCountryPicker';
import LiquidButton from '../ui/LiquidButton';
import SearchSection from './SearchSection';
import { popularFor } from './popularSearches';
import { FlagSphere } from '../ui/FlagChip';

export default function MobileSearchSheet({
  edition = 'client',
  open = false,
  dark = false,
  onClose,
  country = 'IN',
  setCountry,
  value = '',
  onChange,
  onClear,
  onSubmit,
  groups = [],
  flatItems = [],
  activeIndex = -1,
  onSelect,
  onHover,
  onMove,
  loading = false,
  error = '',
  notice = '',
  noticeCountry = '',
  scanning = false,
  ctaLabel = 'Sweep leads',
  inputRef,
  isRecentMode = false,
  onClearRecents
}) {
  const sheetRef = useRef(null);
  const localInputRef = useRef(null);
  const ref = inputRef || localInputRef;
  const restoreRef = useRef(null);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;

    restoreRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = setTimeout(() => ref.current?.focus(), 90);

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
        return;
      }
      if (e.key !== 'Tab') return;
      const nodes = sheetRef.current?.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!nodes || !nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    const vv = window.visualViewport;
    const syncHeight = () => {
      if (!sheetRef.current || !vv) return;
      sheetRef.current.style.setProperty('--os-vvh', `${vv.height}px`);
    };
    syncHeight();
    vv?.addEventListener('resize', syncHeight);

    document.addEventListener('keydown', onKey);

    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      vv?.removeEventListener('resize', syncHeight);
      document.body.style.overflow = prevOverflow;
      const restore = restoreRef.current;
      if (restore && typeof restore.focus === 'function') {
        setTimeout(() => restore.focus(), 40);
      }
    };
  }, [open, onClose, ref]);

  if (!open || typeof document === 'undefined') return null;

  const isMaster = edition === 'master';
  const popular = popularFor(country, isMaster ? 'master' : 'client');
  const count = flatItems.length;
  const onInputKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      onMove?.(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      onMove?.(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && flatItems[activeIndex]) onSelect?.(flatItems[activeIndex]);
      else onSubmit?.();
    }
  };

  let cursor = 0;

  return createPortal(
    <div className="os-sheet-root">
      <button
        type="button"
        className="os-sheet__backdrop"
        aria-label="Close search"
        onClick={onClose}
        tabIndex={-1}
      />
      <div
        ref={sheetRef}
        className={`os-sheet${dark ? ' os-sheet--dark' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Search category and city"
      >
        <header className="os-sheet__top">
          <button
            type="button"
            className="os-sheet__iconbtn"
            aria-label="Back"
            onClick={onClose}
          >
            <ArrowLeft size={19} />
          </button>

          <OmniCountryPicker country={country} setCountry={setCountry} disabled={scanning} />

          <form
            className="os-sheet__input"
            onSubmit={(e) => {
              e.preventDefault();
              if (activeIndex >= 0 && flatItems[activeIndex]) onSelect?.(flatItems[activeIndex]);
              else onSubmit?.();
            }}
          >
            <Search size={16} aria-hidden="true" />
            <input
              id="os-sheet-search-input"
              name="mobileSearchQuery"
              ref={ref}
              className="os-sheet-input"
              type="search"
              enterKeyHint="search"
              value={value}
              onChange={(e) => onChange?.(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={isMaster ? 'Category + District, County or State' : 'Search category or city'}
              aria-label={isMaster ? 'Search category and district or state' : 'Search category and city'}
              role="combobox"
              aria-expanded={count > 0}
              aria-controls="os-sheet-listbox"
              aria-autocomplete="list"
              aria-activedescendant={activeIndex >= 0 ? `os-opt-${activeIndex}` : undefined}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck="false"
            />
            {value ? (
              <button type="button" className="os-sheet__clear" aria-label="Clear search" onClick={onClear}>
                <X size={15} />
              </button>
            ) : null}
          </form>

          <button type="button" className="os-sheet__cancel" onClick={onClose}>Cancel</button>
        </header>

        <div
          id="os-sheet-listbox"
          role="listbox"
          aria-label="Search suggestions"
          className="os-sheet__body"
        >
          {notice && (
            <div className="os-sheet__notice" role="status" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {noticeCountry && <FlagSphere code={noticeCountry} size={14} />}
              <span>{notice}</span>
            </div>
          )}
          {isRecentMode && groups.length > 0 && (
            <div className="os-sheet__sectionlabel">
              <Sparkles size={13} /> Recent searches
              {onClearRecents && (
                <button type="button" className="os-link" onClick={onClearRecents}>Clear</button>
              )}
            </div>
          )}

          {loading && count === 0 && (
            <div className="os-sheet__loading" role="status">
              <span className="os-dot" /> Searching categories and locations…
            </div>
          )}

          {error && <div className="os-state os-state--error" role="status">{error}</div>}

          {groups.map((group) => {
            const start = cursor;
            cursor += group.items.length;
            return (
              <SearchSection
                key={group.id}
                group={group}
                startIndex={start}
                activeIndex={activeIndex}
                typedQuery={value}
                onSelect={onSelect}
                onHover={onHover}
              />
            );
          })}

          {!loading && !error && count === 0 && (
            <div className="os-state">
              <span className="os-state__title">
                {isRecentMode ? 'Search a category and city' : `No matches for “${value.trim()}”`}
              </span>
              <span className="os-state__body">
                {isRecentMode
                  ? 'Try “dental clinics in Pune” or pick a popular search below.'
                  : 'Press the button below to sweep the exact text, or refine it.'}
              </span>
            </div>
          )}

          {isRecentMode && (
            <div className="os-popular">
              <span className="os-popular__label">Popular searches</span>
              <div className="os-popular__chips">
                {popular.map((p) => (
                  <button
                    key={`${p.q}-${p.c}`}
                    type="button"
                    className="os-chip"
                    onClick={() => {
                      onChange?.(`${p.q} in ${p.c}`);
                    }}
                  >
                    {p.q} <span>in {p.c}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <footer className="os-sheet__foot">
          <LiquidButton
            variant="primary"
            size="lg"
            icon={Play}
            onClick={onSubmit}
            disabled={scanning}
            style={{ width: '100%' }}
          >
            {scanning ? 'Sweeping…' : ctaLabel}
          </LiquidButton>
        </footer>
      </div>
    </div>,
    document.body
  );
}
