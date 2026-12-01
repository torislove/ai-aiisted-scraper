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
    name: 'Google Chrome',
    short: 'Chrome',
    mark: 'chrome',
    engine: 'Chromium',
    storeName: 'Chrome Web Store',
    storeUrl: '',
    availability: 'direct',
    note: 'Cockpit works directly. Extension listing is not published yet.'
  },
  firefox: {
    id: 'firefox',
    name: 'Mozilla Firefox',
    short: 'Firefox',
    mark: 'firefox',
    engine: 'Gecko',
    storeName: 'Firefox Add-ons',
    storeUrl: '',
    availability: 'direct',
    note: 'Cockpit works directly. Extension listing is not published yet.'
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
