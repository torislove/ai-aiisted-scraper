'use strict';

/**
 * server/src/engines/registries/index.js
 * Sovereign Professional & Practitioner Registry Coordinator (5 Nations).
 * Direct native HTTP pipelines for licensed individual practitioners and specialists.
 */

const { scrapePractoDoctors } = require('./practoEngine');
const { scrapeUsNppesDoctors } = require('./nppesEngine');
const { scrapeSovereignAngelInvestors } = require('./angelEngine');
const { scrapeIntlPractitioners } = require('./intlPractitionerEngine');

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

  const isMedical = /(?:doctor|dentist|physician|pediatr|gynecol|cardiolog|dermatol|ortho|surgeon|neurol|ophthalm|urolog|gastro|psychiatr|pulmonol|endocrinol|diabetol|oncolog|physiotherap|\bent\b|hospital|clinic)/i.test(lowCat);
  const isAngel = /(?:angel|investor|invester|venture|capital|seed\s*fund|private\s*equity)/i.test(lowCat);

  const runSafe = (name, promise) => promise.catch((err) => {
    if (err?.name !== 'AbortError') {
      console.warn(`[Registries:${name}] Non-fatal failure:`, err?.message || err);
    }
    return [];
  });

  if (isAngel) {
    tasks.push(runSafe('angel', scrapeSovereignAngelInvestors({ category, city, countryCode: cc, onLead, signal })));
  }

  if (isMedical) {
    if (cc === 'IN') {
      tasks.push(runSafe('practo', scrapePractoDoctors({ city, category, maxPages: 3, onLead, signal })));
    } else if (cc === 'US') {
      tasks.push(runSafe('nppes', scrapeUsNppesDoctors({ city, category, limit: maxResults, onLead, signal })));
    } else if (cc === 'GB' || cc === 'AU' || cc === 'AE' || cc === 'CA' || cc === 'DE' || cc === 'FR' || cc === 'IE' || cc === 'NZ' || cc === 'SG') {
      tasks.push(runSafe(`intl_${cc}`, scrapeIntlPractitioners({ city, category, countryCode: cc, maxResults, onLead, signal })));
    }
  }

  const results = await Promise.allSettled(tasks);
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

module.exports = {
  scrapeSovereignRegistries,
  scrapePractoDoctors,
  scrapeUsNppesDoctors,
  scrapeSovereignAngelInvestors,
  scrapeIntlPractitioners
};
