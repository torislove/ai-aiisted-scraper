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
const { classifyQuery, passesUniversalPurityGate } = require('../../taxonomy/classifier');

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const SPECIALTY_MAP = {
  dentist: 'dentist',
  dentists: 'dentist',
  dental: 'dentist',
  'dental doctors': 'dentist',
  orthodont: 'orthodontist',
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
  'eye doctor': 'ophthalmologist',
  ent: 'ear-nose-throat-ent-specialist',
  gastroenterologist: 'gastroenterologist',
  urologist: 'urologist',
  nephrologist: 'nephrologist',
  oncologist: 'oncologist',
  diabetologist: 'diabetologist',
  endocrinologist: 'endocrinologist',
  pulmonologist: 'pulmonologist',
  psychiatrist: 'psychiatrist',
  physiotherapist: 'physiotherapist',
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

function parseJsonLdDoctors(html, { city, category }) {
  const results = [];
  const ldRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = ldRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1]);
      const items = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.itemListElement) ? parsed.itemListElement.map((x) => x.item || x) : [parsed]);
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const typeStr = String(item['@type'] || '');
        if (!/Physician|Dentist|Person|MedicalOrganization|LocalBusiness/i.test(typeStr)) continue;
        const name = String(item.name || '').trim();
        if (!name || name.length < 3) continue;
        const addrObj = item.address && typeof item.address === 'object' ? item.address : {};
        const locality = String(addrObj.addressLocality || addrObj.streetAddress || city).trim();
        const rawPhone = String(item.telephone || '').trim();
        const phoneInfo = rawPhone ? parsePhoneDetails(rawPhone, 'IN') : {};
        const specLabel = String(item.medicalSpecialty || '').trim();
        results.push({
          name,
          category: specLabel ? `${specLabel} · Doctors & Medical Practitioners` : 'Doctors & Medical Practitioners',
          matchedSubcategory: specLabel || category,
          address: [addrObj.streetAddress, locality, city].filter(Boolean).join(', ') || city,
          locality,
          city,
          country: 'IN',
          phone: phoneInfo.primary || rawPhone || '',
          mobilePhone: phoneInfo.mobile || '',
          landlinePhone: phoneInfo.landline || '',
          isMobile: Boolean(phoneInfo.isMobile),
          whatsappAvailable: Boolean(phoneInfo.whatsappLink),
          whatsappLink: phoneInfo.whatsappLink || '',
          practoUrl: String(item.url || '').split('?')[0],
          website: '',
          rating: Number(item.aggregateRating?.ratingValue) || null,
          reviewsCount: Number(item.aggregateRating?.reviewCount) || null,
          entityType: 'individual',
          source: 'practo_registry',
          verified: true
        });
      }
    } catch (_) {}
  }
  return results;
}

async function fetchPractoHtml(url, signal) {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5500)]) : AbortSignal.timeout(5500)
    });
    if (res.ok) {
      const txt = await res.text();
      if (txt && (txt.includes('listing-doctor-card') || txt.includes('application/ld+json'))) return txt;
    }
  } catch (_) {}

  // TLS sidecar fallback when Cloudflare blocks direct Node TLS fingerprint
  try {
    const sidecarUrl = (process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '');
    const sRes = await fetch(`${sidecarUrl}/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, timeout: 7 }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8500)]) : AbortSignal.timeout(8500)
    });
    if (sRes.ok) {
      const data = await sRes.json();
      return data?.text || data?.html || '';
    }
  } catch (_) {}
  return '';
}

const PRACTO_PARENT_HUB = {
  chilakaluripet: 'guntur', narasaraopet: 'guntur', sattenapalle: 'guntur',
  tenali: 'guntur', bapatla: 'guntur', mangalagiri: 'vijayawada'
};

async function scrapePractoDoctors({
  city = 'Hyderabad',
  category = 'doctors',
  maxPages = 2,
  onLead,
  signal
}) {
  const rawBaseCity = String(city || 'Hyderabad').split(',')[0].trim();
  const cleanCitySlug = rawBaseCity.toLowerCase().replace(/\s+/g, '-');
  const specialtySlug = resolvePractoSlug(category);
  const puritySpec = classifyQuery(category, 'IN');
  const collected = [];
  const seenNames = new Set();
  const cityHubs = PRACTO_PARENT_HUB[rawBaseCity.toLowerCase()]
    ? [cleanCitySlug, PRACTO_PARENT_HUB[rawBaseCity.toLowerCase()]]
    : [cleanCitySlug];

  for (const hubSlug of cityHubs) {
    if (signal?.aborted || collected.length >= 10) break;
    for (let page = 1; page <= maxPages; page++) {
      if (signal?.aborted) break;
      const url = page === 1
        ? `https://www.practo.com/${hubSlug}/${specialtySlug}`
        : `https://www.practo.com/${hubSlug}/${specialtySlug}?page=${page}`;

      try {
        const html = await fetchPractoHtml(url, signal);
        if (!html) break;
        const cards = html.split(/class="[^"]*listing-doctor-card[^"]*"/i);

        if (cards.length <= 1) {
          // Fallback: parse structured JSON-LD physician/dentist schema blocks
          const jsonLdItems = parseJsonLdDoctors(html, { city: rawBaseCity, category });
        for (const raw of jsonLdItems) {
          if (signal?.aborted) break;
          const k = raw.name.toLowerCase();
          if (seenNames.has(k)) continue;
          const lead = normalizeLead(raw, 'practo_registry');
          if (isUnsafeLeadOrUrl(lead) || !passesUniversalPurityGate(lead, puritySpec)) continue;
          seenNames.add(k);
          collected.push(lead);
          if (typeof onLead === 'function') onLead(lead);
        }
        if (jsonLdItems.length === 0) break;
        continue;
      }

      for (let i = 1; i < cards.length; i++) {
        if (signal?.aborted) break;
        const block = cards[i];

        const nameMatch = block.match(/<h2[^>]*class="[^"]*doctor-name[^"]*"[^>]*>([^<]+)<\/h2>/i) ||
                          block.match(/<h2[^>]*>([^<]+)<\/h2>/i);
        const name = nameMatch ? nameMatch[1].replace(/<[^>]+>/g, '').trim() : '';
        if (!name || name.length < 3 || /popular specialities/i.test(name) || seenNames.has(name.toLowerCase())) continue;

        const linkMatch = block.match(/<a[^>]*href="([^"]*\/doctor\/[^"]*)"[^>]*>/i);
        const practoUrl = linkMatch ? (linkMatch[1].startsWith('http') ? linkMatch[1] : `https://www.practo.com${linkMatch[1]}`) : '';

        const specMatch = block.match(/<div[^>]*class="[^"]*u-d-flex[^"]*"[^>]*>\s*<span>([^<]+)<\/span>/i) ||
                          block.match(/<div class="[^"]*u-grey_3-text[^"]*"><span>([^<]+)<\/span>/i);
        const specialization = specMatch ? specMatch[1].replace(/<[^>]+>/g, '').trim() : '';

        const clinicMatch = block.match(/<span[^>]*data-qa-id="doctor_clinic_name"[^>]*>([^<]+)<\/span>/i);
        const clinic = clinicMatch ? clinicMatch[1].replace(/<[^>]+>/g, '').trim() : '';

        const localityMatch = block.match(/<span[^>]*data-qa-id="practice_locality"[^>]*>([^<]+)<\/span>/i);
        const locality = localityMatch ? localityMatch[1].replace(/<[^>]+>/g, '').trim() : city;

        const feeMatch = block.match(/₹\s*(\d+)/i) || block.match(/data-qa-id="consultation_fee"[^>]*>([^<]+)</i);
        const fee = feeMatch ? feeMatch[1] || feeMatch[0] : '';

        const expMatch = block.match(/(\d+\s*years?\s*experience)/i);
        const experience = expMatch ? expMatch[1] : '';

        const extractedPh = extractPhonesFromText(block, 'IN');
        const fullAddress = clinic ? `${clinic}, ${locality}, ${city}` : `${locality}, ${city}`;

        const rawLead = {
          name,
          category: specialization ? `${specialization} · Doctors & Medical Practitioners` : 'Doctors & Medical Practitioners',
          matchedSubcategory: specialization || category,
          address: fullAddress,
          locality,
          city,
          country: 'IN',
          phone: extractedPh.mobilePhone || extractedPh.landlinePhone || '',
          mobilePhone: extractedPh.mobilePhone || '',
          landlinePhone: extractedPh.landlinePhone || '',
          whatsappLink: extractedPh.whatsappLink || '',
          whatsappAvailable: Boolean(extractedPh.whatsappLink),
          practoUrl: practoUrl.split('?')[0],
          website: '',
          consultationFee: fee ? `₹${fee}` : '',
          experience,
          clinicAffiliation: clinic,
          entityType: 'individual',
          source: 'practo_registry',
          verified: true
        };

        const lead = normalizeLead(rawLead, 'practo_registry');
        if (isUnsafeLeadOrUrl(lead) || !passesUniversalPurityGate(lead, puritySpec)) continue;

        seenNames.add(name.toLowerCase());
        collected.push(lead);
        if (typeof onLead === 'function') onLead(lead);
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.warn(`[Practo] Scrape error on ${url}:`, err?.message || err);
      }
      break;
    }
    }
  }

  return collected;
}

module.exports = {
  scrapePractoDoctors
};
