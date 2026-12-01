import { useCallback, useState } from 'react';
import { getPlanPricing, SUPPORTED_PRICING_MARKETS } from '../data/pricingModels';

export function usePricingCountry(initial = 'IN') {
  const [country, setCountry] = useState(initial);
  const [accuracy, setAccuracy] = useState(null);
  const [status, setStatus] = useState('idle');

  const choose = useCallback((code) => {
    const cc = String(code || '').toUpperCase();
    if (SUPPORTED_PRICING_MARKETS.includes(cc)) {
      setCountry(cc);
      return cc;
    }
    return null;
  }, []);

  const requestLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unavailable');
      return;
    }
    setStatus('requesting');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Country resolution is intentionally left to the caller or a
        // consented self-hosted lookup; coordinates are never stored.
        setAccuracy(pos?.coords?.accuracy ?? null);
        setStatus('resolved');
      },
      () => setStatus('denied'),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 300000 }
    );
  }, []);

  return {
    country,
    setCountry: choose,
    pricing: getPlanPricing(country),
    markets: SUPPORTED_PRICING_MARKETS,
    status,
    accuracy,
    requestLocation
  };
}
