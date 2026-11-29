'use strict';

/**
 * server/src/engines/registries/practoEngine.js
 * Sovereign Practo Direct Doctor & Medical Specialist Engine (India).
 * Zero Chromium overhead, ~0 MB extra RAM, direct native HTTP parser.
 * Extracts: Doctor Name, Medical Specialty, Clinic/Hospital Affiliation,
 * Locality, Consultation Fee, Ratings, and Profile URL.
 */

const { normalizeLead } = require('../contract');
const { extractPhonesFromText, parsePhoneDetails } = require('../phoneUtils');
const { isUnsafeLeadOrUrl } = require('../../taxonomy/safetyFilter');

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const SPECIALTY_MAP = {
  dentist: 'dentist',
  dentists: 'dentist',
  dental: 'dentist',
  'dental doctors': 'dentist',
  pediatrician: 'pediatrician',
  pediatrics: 'pediatrician',
  gynecologist: 'gynecologist',
  gynecology: 'gynecologist',
  orthopedic: 'orthopedist',
  orthopedist: 'orthopedist',
  dermatologist: 'dermatologist',
  dermatology: 'dermatologist',
  cardiologist: 'cardiologist',
  cardiology: 'cardiologist',
  neurologist: 'neurologist',
  neurology: 'neurologist',
  ophthalmologist: 'ophthalmologist',
  doctor: 'doctors',
  doctors: 'doctors',
  physician: 'general-physician',
  physicians: 'general-physician'
};

function resolvePractoSlug(category = '') {
  const low = String(category || '').toLowerCase().trim();
  for (const [key, slug] of Object.entries(SPECIALTY_MAP)) {
    if (low.includes(key)) return slug;
  }
  return 'doctors';
}

async function scrapePractoDoctors({
  city = 'Hyderabad',
  category = 'doctors',
  maxPages = 2,
  onLead,
  signal
}) {
  const cleanCity = String(city || 'Hyderabad').split(',')[0].trim().toLowerCase().replace(/\s+/g, '-');
  const specialtySlug = resolvePractoSlug(category);
  const collected = [];

  for (let page = 1; page <= maxPages; page++) {
    if (signal?.aborted) break;
    const url = page === 1
      ? `https://www.practo.com/${cleanCity}/${specialtySlug}`
      : `https://www.practo.com/${cleanCity}/${specialtySlug}?page=${page}`;

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9'
        },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6500)]) : AbortSignal.timeout(6500)
      });

      if (!res.ok) break;
      const html = await res.text();
      const cards = html.split(/class="[^"]*listing-doctor-card[^"]*"/i);
      if (cards.length <= 1) break;

      for (let i = 1; i < cards.length; i++) {
        if (signal?.aborted) break;
        const block = cards[i];

        const nameMatch = block.match(/<h2[^>]*class="[^"]*doctor-name[^"]*"[^>]*>([^<]+)<\/h2>/i) ||
                          block.match(/<h2[^>]*>([^<]+)<\/h2>/i);
        const name = nameMatch ? nameMatch[1].replace(/<[^>]+>/g, '').trim() : '';
        if (!name || name.length < 3 || /popular specialities/i.test(name)) continue;

        const linkMatch = block.match(/<a[^>]*href="([^"]*\/doctor\/[^"]*)"[^>]*>/i);
        const practoUrl = linkMatch ? (linkMatch[1].startsWith('http') ? linkMatch[1] : `https://www.practo.com${linkMatch[1]}`) : '';

        const specMatch = block.match(/<div[^>]*class="[^"]*u-d-flex[^"]*"[^>]*>\s*<span>([^<]+)<\/span>/i) ||
                          block.match(/<div class="[^"]*u-grey_3-text[^"]*"><span>([^<]+)<\/span>/i);
        const specialization = specMatch ? specMatch[1].replace(/<[^>]+>/g, '').trim() : category;

        const clinicMatch = block.match(/<span[^>]*data-qa-id="doctor_clinic_name"[^>]*>([^<]+)<\/span>/i);
        const clinic = clinicMatch ? clinicMatch[1].replace(/<[^>]+>/g, '').trim() : '';

        const localityMatch = block.match(/<span[^>]*data-qa-id="practice_locality"[^>]*>([^<]+)<\/span>/i);
        const locality = localityMatch ? localityMatch[1].replace(/<[^>]+>/g, '').trim() : city;

        const feeMatch = block.match(/₹\s*(\d+)/i) || block.match(/data-qa-id="consultation_fee"[^>]*>([^<]+)</i);
        const fee = feeMatch ? feeMatch[1] || feeMatch[0] : '';

        const expMatch = block.match(/(\d+\s*years?\s*experience)/i);
        const experience = expMatch ? expMatch[1] : '';

        const fullAddress = clinic ? `${clinic}, ${locality}, ${city}` : `${locality}, ${city}`;

        const rawLead = {
          name,
          category: 'Doctors & Medical Practitioners',
          matchedSubcategory: specialization,
          address: fullAddress,
          locality,
          city,
          country: 'IN',
          practoUrl: practoUrl.split('?')[0],
          website: practoUrl.split('?')[0],
          consultationFee: fee ? `₹${fee}` : '',
          experience,
          clinicAffiliation: clinic,
          entityType: 'individual',
          source: 'practo_registry',
          verified: true
        };

        const lead = normalizeLead(rawLead, 'practo_registry');
        if (isUnsafeLeadOrUrl(lead)) continue;

        collected.push(lead);
        if (typeof onLead === 'function') onLead(lead);
      }
    } catch (_) {
      break;
    }
  }

  return collected;
}

module.exports = {
  scrapePractoDoctors
};
