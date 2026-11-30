// Development-only auth shortcut. Never active in a production build.
const DEV_SKIP_KEY = 'scraper_dev_skip_auth';

export function devAuthSkipped() {
  if (!import.meta.env.DEV) return false;
  try {
    return sessionStorage.getItem(DEV_SKIP_KEY) === '1';
  } catch (_) {
    return false;
  }
}

export function enableDevAuthSkip() {
  try {
    sessionStorage.setItem(DEV_SKIP_KEY, '1');
  } catch (_) {}
}

export function clearDevAuthSkip() {
  try {
    sessionStorage.removeItem(DEV_SKIP_KEY);
  } catch (_) {}
}
