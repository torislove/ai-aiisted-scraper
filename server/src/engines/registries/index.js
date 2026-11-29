'use strict';

/**
 * server/src/engines/registries/index.js
 * Sovereign Professional & Practitioner Registry Coordinator (5 Nations).
 * Direct native HTTP pipelines for licensed individual practitioners and specialists.
 */

const { scrapePractoDoctors } = require('./practoEngine');
const { scrapeUsNppesDoctors } = require('./nppesEngine');

async function scrapeSovereignRegistries({
  category = 'doctors',
  city = 'Hyderabad',
  countryCode = 'IN',
  maxResults = 25,
  onLead,
  signal
}) {
  const cc = String(countryCode || 'IN').toUpperCase();
  const lowCat = String(category || '').toLowerCase();
  const tasks = [];

  const isMedical = /(?:doctor|dentist|physician|pediatr|gynecol|cardiolog|dermatol|ortho|surgeon)/i.test(lowCat);

  if (cc === 'IN') {
    if (isMedical) {
      tasks.push(scrapePractoDoctors({ city, category, maxPages: 3, onLead, signal }).catch(() => []));
    }
  } else if (cc === 'US') {
    if (isMedical) {
      tasks.push(scrapeUsNppesDoctors({ city, category, limit: maxResults, onLead, signal }).catch(() => []));
    }
  }

  const results = await Promise.allSettled(tasks);
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

module.exports = {
  scrapeSovereignRegistries,
  scrapePractoDoctors,
  scrapeUsNppesDoctors
};
