/**
 * shared/utils/editionCompareHelpers.js
 * Pure helper utilities separated from EditionCompareModal.jsx to preserve Vite React Fast Refresh.
 */

import {
  CLIENT_ORIGIN,
  MASTER_ORIGIN,
  isMasterRuntime,
  navigateUnifiedUrl
} from '../../client/src/v2/utils/editionSwitch';

export const EDITION_SKIP_KEY = 'lp_skip_edition_modal_until';
export const EDITION_SKIP_MS = 24 * 60 * 60 * 1000;

export function shouldSkipEditionModal() {
  try {
    const raw = localStorage.getItem(EDITION_SKIP_KEY);
    if (!raw) return false;
    const until = Number(raw);
    if (!Number.isFinite(until) || until <= Date.now()) {
      localStorage.removeItem(EDITION_SKIP_KEY);
      return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

/** Skip the compare guide for exactly one day, then show it again. */
export function rememberEditionSkipForOneDay(enabled) {
  try {
    if (enabled) localStorage.setItem(EDITION_SKIP_KEY, String(Date.now() + EDITION_SKIP_MS));
    else localStorage.removeItem(EDITION_SKIP_KEY);
  } catch (_) { /* storage can be blocked */ }
}

export function editionSkipExpiresAt() {
  try {
    const until = Number(localStorage.getItem(EDITION_SKIP_KEY));
    return Number.isFinite(until) ? until : 0;
  } catch (_) {
    return 0;
  }
}

/**
 * Always open the destination edition on its landing search bar, with the
 * selected role already active. `focus=search` tells the landing page to put
 * the caret in the search field and open the suggestion panel.
 */
export function buildEditionSwitchUrl(targetEdition, { query = '', city = '', country = 'IN', destination = '' } = {}) {
  const origin = targetEdition === 'master' ? MASTER_ORIGIN : CLIENT_ORIGIN;
  if (destination) {
    return `${origin}${destination.startsWith('/') ? destination : `/${destination}`}`;
  }
  const params = new URLSearchParams();
  if (country) params.set('country', String(country).toUpperCase());
  if (query) params.set('q', query);
  if (city) params.set('city', city);
  params.set('focus', 'search');
  return `${origin}/?${params.toString()}`;
}

/** Ask the mounted EditionSwitchHost to explain the edition change. */
export function requestEditionSwitch(targetEdition, context = {}) {
  if (typeof window === 'undefined') return;

  if (shouldSkipEditionModal()) {
    const currentEdition = isMasterRuntime() ? 'master' : 'client';
    if (targetEdition === currentEdition) {
      window.dispatchEvent(new Event('scraper:focus-search'));
      return;
    }
    void navigateUnifiedUrl(buildEditionSwitchUrl(targetEdition, context));
    return;
  }

  window.dispatchEvent(new CustomEvent('scraper:request-edition', {
    detail: { target: targetEdition, context }
  }));
}
