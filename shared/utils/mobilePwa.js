/**
 * shared/utils/mobilePwa.js
 * Unified PWA facade for both Mobile & Windows Desktop Chrome/Edge.
 * Delegates lifecycle, install prompts, and zero-cache auto-updates to pwaRuntime.js.
 */

import {
  canPromptPwaInstall,
  promptPwaInstall,
  initPwaRuntime,
  isStandaloneInstalled
} from './pwaRuntime';

export function canPromptMobileInstall() {
  return canPromptPwaInstall();
}

export async function promptMobileInstall() {
  return promptPwaInstall();
}

export function initMobilePwaIfEligible(options = {}) {
  return initPwaRuntime(options);
}

export { canPromptPwaInstall, promptPwaInstall, isStandaloneInstalled };
