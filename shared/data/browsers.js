/**
 * shared/data/browsers.js
 * The only browser catalogue. Store availability is stated honestly: only Edge
 * has an official listing today; Chrome and Firefox run the cockpit directly
 * until their listings exist. Add a real URL here and the UI follows.
 */

export const EDGE_STORE_URL = 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm';

export const BROWSERS = {
  chrome: {
    id: 'chrome',
    name: 'Google Chrome & Android',
    short: 'Chrome',
    mark: 'chrome',
    engine: 'Chromium',
    storeName: 'Built-In Browser RAM Engine',
    storeUrl: '',
    availability: 'direct',
    note: 'Chrome extension not required — runs directly on your Desktop & Android device RAM via Web Workers.'
  },
  firefox: {
    id: 'firefox',
    name: 'Mozilla Firefox',
    short: 'Firefox',
    mark: 'firefox',
    engine: 'Gecko',
    storeName: 'Firefox Add-ons (or Direct Engine)',
    storeUrl: '',
    availability: 'direct',
    note: 'Works directly on Firefox using your Browser RAM Engine; AMO add-on optional when linked in Admin.'
  },
  edge: {
    id: 'edge',
    name: 'Microsoft Edge',
    short: 'Edge',
    mark: 'edge',
    engine: 'Chromium',
    storeName: 'Microsoft Edge Add-ons',
    storeUrl: EDGE_STORE_URL,
    availability: 'store',
    note: 'Official add-on listing available.'
  }
};

export const BROWSER_LIST = [BROWSERS.chrome, BROWSERS.firefox, BROWSERS.edge];

export function getBrowser(id) {
  const key = String(id || '').toLowerCase();
  if (key.includes('firefox')) return BROWSERS.firefox;
  if (key.includes('edge')) return BROWSERS.edge;
  if (key.includes('chrome') || key.includes('chromium') || key.includes('brave') || key.includes('opera')) return BROWSERS.chrome;
  return null;
}

export function detectBrowser() {
  if (typeof navigator === 'undefined') return null;
  const ua = String(navigator.userAgent || '');
  if (/Edg\//i.test(ua)) return BROWSERS.edge;
  if (/Firefox\//i.test(ua)) return BROWSERS.firefox;
  if (/Chrome\/|Chromium\//i.test(ua)) return BROWSERS.chrome;
  return null;
}

export function detectUserBrowser() {
  if (typeof navigator === 'undefined') {
    return {
      name: 'Google Chrome',
      slug: 'chrome',
      storeName: 'Chrome Web Store',
      storeUrl: '',
      hasDirectStore: false,
      isFreeStore: false,
      instructionsUrl: 'chrome://extensions',
      badge: 'Chrome'
    };
  }
  const ua = navigator.userAgent;
  if (/Edg\//i.test(ua)) {
    const browser = BROWSERS.edge;
    return {
      name: browser.name,
      slug: browser.id,
      storeName: browser.storeName,
      storeUrl: browser.storeUrl,
      hasDirectStore: Boolean(browser.storeUrl),
      isFreeStore: true,
      instructionsUrl: 'edge://extensions',
      badge: browser.short
    };
  }
  if (/Firefox\//i.test(ua)) {
    const browser = BROWSERS.firefox;
    return {
      name: browser.name,
      slug: browser.id,
      storeName: browser.storeName,
      storeUrl: browser.storeUrl,
      hasDirectStore: Boolean(browser.storeUrl),
      isFreeStore: true,
      instructionsUrl: 'about:addons',
      badge: browser.short
    };
  }
  if (/OPR\/|Opera\//i.test(ua)) {
    const browser = BROWSERS.chrome;
    return {
      name: 'Opera',
      slug: 'opera',
      storeName: 'Chrome Web Store',
      storeUrl: browser.storeUrl,
      hasDirectStore: Boolean(browser.storeUrl),
      isFreeStore: true,
      instructionsUrl: 'opera://extensions',
      badge: 'Opera'
    };
  }
  if (/Brave/i.test(ua) || (typeof navigator.brave !== 'undefined' && typeof navigator.brave.isBrave === 'function')) {
    const browser = BROWSERS.chrome;
    return {
      name: 'Brave',
      slug: 'brave',
      storeName: 'Chrome Web Store',
      storeUrl: browser.storeUrl,
      hasDirectStore: Boolean(browser.storeUrl),
      isFreeStore: true,
      instructionsUrl: 'brave://extensions',
      badge: 'Brave'
    };
  }
  const browser = BROWSERS.chrome;
  return {
    name: browser.name,
    slug: browser.id,
    storeName: browser.storeName,
    storeUrl: browser.storeUrl,
    hasDirectStore: Boolean(browser.storeUrl),
    isFreeStore: false,
    instructionsUrl: 'chrome://extensions',
    badge: browser.short
  };
}
