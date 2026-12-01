export function safeReturnPath(raw, fallback = '/command') {
  if (typeof raw !== 'string') return fallback;
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('://')) {
    return fallback;
  }
  if (/[<>"']/.test(value)) return fallback;
  return value;
}
