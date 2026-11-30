/** Country-aware starter queries for empty and mobile search states. */

export const POPULAR_SEARCHES = {
  IN: [
    { q: 'hospitals', c: 'Hyderabad' },
    { q: 'dental clinics', c: 'Pune' },
    { q: 'business schools', c: 'Hyderabad' },
    { q: 'photographers', c: 'Delhi' },
    { q: 'chartered accountants', c: 'Mumbai' }
  ],
  US: [
    { q: 'photographers', c: 'Dallas' },
    { q: 'dentists', c: 'Austin' },
    { q: 'real estate agents', c: 'Miami' },
    { q: 'law firms', c: 'Chicago' },
    { q: 'hvac contractors', c: 'Phoenix' }
  ],
  GB: [
    { q: 'solicitors', c: 'London' },
    { q: 'dentists', c: 'Manchester' },
    { q: 'architects', c: 'Bristol' },
    { q: 'restaurants', c: 'Edinburgh' },
    { q: 'plumbers', c: 'Leeds' }
  ],
  AU: [
    { q: 'dental implants', c: 'Sydney' },
    { q: 'photographers', c: 'Melbourne' },
    { q: 'real estate agents', c: 'Brisbane' },
    { q: 'builders', c: 'Perth' },
    { q: 'cafes', c: 'Adelaide' }
  ],
  AE: [
    { q: 'real estate', c: 'Dubai' },
    { q: 'dental clinics', c: 'Abu Dhabi' },
    { q: 'business setup consultants', c: 'Dubai' },
    { q: 'photographers', c: 'Sharjah' },
    { q: 'salons', c: 'Dubai' }
  ]
};

export function popularFor(country = 'IN') {
  return POPULAR_SEARCHES[String(country || 'IN').toUpperCase()] || POPULAR_SEARCHES.IN;
}

export default POPULAR_SEARCHES;
