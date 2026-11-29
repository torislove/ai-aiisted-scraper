/**
 * shared/utils/editionCompareHelpers.js
 * Pure helper utilities separated from EditionCompareModal.jsx to preserve Vite React Fast Refresh.
 */

import { CLIENT_ORIGIN, MASTER_ORIGIN } from '../../client/src/v2/utils/editionSwitch';

export const EDITION_SKIP_KEY = 'lp_skip_edition_modal';

export function shouldSkipEditionModal() {
  try {
    return localStorage.getItem(EDITION_SKIP_KEY) === '1';
  } catch (_) {
    return false;
  }
}

export function buildEditionSwitchUrl(targetEdition, { query = '', city = '', country = 'IN' } = {}) {
  const origin = targetEdition === 'master' ? MASTER_ORIGIN : CLIENT_ORIGIN;
  const params = new URLSearchParams();
  if (country) params.set('country', String(country).toUpperCase());
  if (query) params.set('q', query);
  if (city) params.set('city', city);
  const suffix = params.toString() ? `/command?${params.toString()}` : '/';
  return `${origin}${suffix}`;
}
