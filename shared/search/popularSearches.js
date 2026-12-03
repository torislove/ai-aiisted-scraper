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

/** Strictly District/County/LGA/Emirate & State presets for Master Edition (zero city-only items). */
export const MASTER_POPULAR_SEARCHES = {
  IN: [
    { q: 'paint dealers', c: 'Guntur District, Andhra Pradesh' },
    { q: 'hospitals', c: 'Hyderabad District, Telangana' },
    { q: 'dental clinics', c: 'Pune District, Maharashtra' },
    { q: 'hardware stores', c: 'NTR District, Andhra Pradesh' },
    { q: 'software companies', c: 'Telangana' }
  ],
  US: [
    { q: 'roofing contractors', c: 'Harris County, Texas' },
    { q: 'dentists', c: 'Travis County, Texas' },
    { q: 'law firms', c: 'Cook County, Illinois' },
    { q: 'hvac contractors', c: 'Dallas County, Texas' },
    { q: 'medical clinics', c: 'California' }
  ],
  GB: [
    { q: 'solicitors', c: 'Greater London, England' },
    { q: 'dentists', c: 'Greater Manchester, England' },
    { q: 'architects', c: 'Kent, England' },
    { q: 'plumbers', c: 'West Midlands, England' },
    { q: 'accountants', c: 'Scotland' }
  ],
  AU: [
    { q: 'dental implants', c: 'Greater Sydney, New South Wales' },
    { q: 'solar installers', c: 'Greater Melbourne, Victoria' },
    { q: 'builders', c: 'City of Brisbane, Queensland' },
    { q: 'electricians', c: 'City of Parramatta, New South Wales' },
    { q: 'medical centres', c: 'New South Wales' }
  ],
  AE: [
    { q: 'real estate', c: 'Dubai Emirate, Dubai' },
    { q: 'dental clinics', c: 'Abu Dhabi Region, Abu Dhabi' },
    { q: 'logistics companies', c: 'Sharjah Emirate, Sharjah' },
    { q: 'clinics', c: 'Al Ain Region, Abu Dhabi' },
    { q: 'contractors', c: 'Abu Dhabi' }
  ]
};

export function popularFor(country = 'IN', edition = 'client') {
  const cc = String(country || 'IN').toUpperCase();
  const table = edition === 'master' ? MASTER_POPULAR_SEARCHES : POPULAR_SEARCHES;
  return table[cc] || table.IN;
}

export default POPULAR_SEARCHES;
