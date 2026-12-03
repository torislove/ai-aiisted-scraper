'use strict';

/**
 * server/src/engines/registries/nppesEngine.js
 * Official US Federal CMS NPPES Doctor & Specialist Registry API.
 * 100% Free, Official US Government Data, Zero API Cost, Zero Chromium.
 * Extracts: Doctor Legal Name, Credential (MD, DO, DDS), NPI ID,
 * Taxonomy Specialty, Practice Address, City, State, and Direct Practice Phone.
 */

const { normalizeLead } = require('../contract');
const { parsePhoneDetails } = require('../phoneUtils');
const { isUnsafeLeadOrUrl } = require('../../taxonomy/safetyFilter');
const { classifyQuery, passesUniversalPurityGate } = require('../../taxonomy/classifier');

const US_STATE_BY_CITY = {
  dallas: 'TX', houston: 'TX', austin: 'TX', sanantonio: 'TX', fortworth: 'TX', plano: 'TX', frisco: 'TX', irving: 'TX', arlington: 'TX',
  newyork: 'NY', nyc: 'NY', buffalo: 'NY', albany: 'NY',
  losangeles: 'CA', sanfrancisco: 'CA', sandiego: 'CA', sanjose: 'CA', sacramento: 'CA', fresno: 'CA', oakland: 'CA',
  chicago: 'IL', miami: 'FL', orlando: 'FL', tampa: 'FL', jacksonville: 'FL', atlanta: 'GA', seattle: 'WA', boston: 'MA',
  phoenix: 'AZ', denver: 'CO', philadelphia: 'PA', detroit: 'MI', troy: 'MI', charlotte: 'NC', raleigh: 'NC', nashville: 'TN',
  lasvegas: 'NV', portland: 'OR', baltimore: 'MD', columbus: 'OH', indianapolis: 'IN', milwaukee: 'WI', minneapolis: 'MN', neworleans: 'LA'
};

const TAXONOMY_MAP = {
  pediatric: 'Pediatrics',
  pediatrician: 'Pediatrics',
  dental: 'Dentist',
  dentist: 'Dentist',
  dentists: 'Dentist',
  orthodont: 'Orthodontics',
  orthopedic: 'Orthopaedic',
  ophthalmolog: 'Ophthalmology',
  eye: 'Ophthalmology',
  ent: 'Otolaryngology',
  otolaryngolog: 'Otolaryngology',
  gastroenterolog: 'Gastroenterology',
  urolog: 'Urology',
  nephrolog: 'Nephrology',
  oncolog: 'Oncology',
  endocrinolog: 'Endocrinology',
  diabetolog: 'Endocrinology',
  pulmonolog: 'Pulmonary',
  psychiatr: 'Psychiatry',
  gynecolog: 'Obstetrics & Gynecology',
  'ob-gyn': 'Obstetrics & Gynecology',
  cardiology: 'Cardiology',
  cardiologist: 'Cardiology',
  dermatology: 'Dermatology',
  dermatologist: 'Dermatology',
  neurology: 'Neurology',
  surgeon: 'Surgery',
  doctor: 'Internal Medicine',
  doctors: 'Internal Medicine',
  physician: 'Family Medicine'
};

function resolveTaxonomy(category = '') {
  const low = String(category || '').toLowerCase().trim();
  for (const [key, desc] of Object.entries(TAXONOMY_MAP)) {
    if (low.includes(key)) return desc;
  }

  // NPPES rejects "Allopathic & Osteopathic Physicians" as a taxonomy
  // description (error 14), which made every generic "doctors" sweep return
  // zero results. An empty description lists all individual providers instead.
  return '';
}

function resolveState(city = '') {
  const clean = String(city || '').toLowerCase().replace(/[^a-z]/g, '');
  return US_STATE_BY_CITY[clean] || '';
}

async function scrapeUsNppesDoctors({
  city = 'Dallas',
  category = 'doctors',
  limit = 20,
  onLead,
  signal
}) {
  const cleanCity = String(city || 'Dallas').split(',')[0].trim();
  const state = resolveState(cleanCity);
  const taxonomyDesc = resolveTaxonomy(category);
  const puritySpec = classifyQuery(category, 'US');
  const collected = [];

  const params = new URLSearchParams({
    version: '2.1',
    city: cleanCity,
    limit: String(limit)
  });
  if (taxonomyDesc) params.set('taxonomy_description', taxonomyDesc);
  if (state) params.set('state', state);
  // Default to individual licensed practitioners (MD, DO, DDS, DMD)
  params.set('enumeration_type', 'NPI-1');

  const fetchPage = async (searchParams) => {
    const res = await fetch(`https://npiregistry.cms.hhs.gov/api/?${searchParams.toString()}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0 Safari/537.36'
      },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(7000)]) : AbortSignal.timeout(7000)
    });
    if (!res.ok) return null;
    return res.json().catch(() => null);
  };

  try {
    let data = await fetchPage(params);
    // Some mapped specialties are rejected by the API (error 14). Retry the
    // city/state query without the description so the market never goes empty.
    if (taxonomyDesc && !data?.results?.length) {
      const retryParams = new URLSearchParams(params);
      retryParams.delete('taxonomy_description');
      data = await fetchPage(retryParams);
    }
    if (!data?.results || !Array.isArray(data.results)) return collected;

    for (const r of data.results) {
      if (signal?.aborted) break;
      const basic = r.basic || {};
      const firstName = (basic.first_name || '').trim();
      const lastName = (basic.last_name || '').trim();
      const credential = (basic.credential || (taxonomyDesc.includes('Dentist') ? 'DDS' : 'MD')).trim();
      let fullName = '';
      if (lastName) {
        fullName = `Dr. ${firstName} ${lastName}, ${credential}`.trim();
      } else if (basic.organization_name) {
        fullName = basic.organization_name.trim();
      }
      if (!fullName) continue;
      const addr = (r.addresses || []).find((a) => a.address_purpose === 'LOCATION') || r.addresses?.[0] || {};
      const tax = (r.taxonomies || [])[0] || {};
      const phoneInfo = addr.telephone_number ? parsePhoneDetails(addr.telephone_number, 'US') : null;
      const formattedPhone = phoneInfo?.primary || addr.telephone_number || '';

      const rawLead = {
        name: fullName,
        category: tax.desc ? `${tax.desc} · Doctor` : 'Doctors & Medical Practitioners',
        matchedSubcategory: tax.desc || taxonomyDesc,
        address: `${addr.address_1 || ''}, ${addr.city || cleanCity}, ${addr.state || state || 'US'} ${addr.postal_code || ''}`.trim(),
        locality: addr.city || cleanCity,
        city: addr.city || cleanCity,
        state: addr.state || state || '',
        country: 'US',
        phone: formattedPhone,
        mobilePhone: phoneInfo?.mobile || '',
        landlinePhone: phoneInfo?.landline || '',
        isMobile: Boolean(phoneInfo?.isMobile),
        isLandline: Boolean(phoneInfo?.isMobile ? false : phoneInfo?.isLandline),
        whatsappAvailable: Boolean(phoneInfo?.isMobile && phoneInfo?.whatsappLink),
        whatsappLink: phoneInfo?.isMobile ? (phoneInfo?.whatsappLink || '') : '',
        npi: r.number ? String(r.number) : '',
        entityType: 'individual',
        source: 'us_nppes_registry',
        verified: Boolean(formattedPhone)
      };

      const lead = normalizeLead(rawLead, 'us_nppes_registry');
      if (isUnsafeLeadOrUrl(lead) || !passesUniversalPurityGate(lead, puritySpec)) continue;

      collected.push(lead);
      if (typeof onLead === 'function') onLead(lead);
    }
  } catch (_) {}

  return collected;
}

module.exports = {
  scrapeUsNppesDoctors
};
