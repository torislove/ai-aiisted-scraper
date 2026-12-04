'use strict';

/**
 * server/src/taxonomy/classifier.js
 * Universal Semantic Domain Gating Engine & Query Classifier.
 * 1. Generic Umbrellas (e.g. 'hospitals', 'clinics', 'dental', 'schools', 'contractors', 'lawyers', etc.)
 *    resolve via umbrellas.js into ALL specialty sub-categories with umbrella-safe purity filters.
 * 2. Particular Niches (e.g. 'orthopedic hospital', 'dental implants', 'eye hospital', 'plumber')
 *    enforce strict single-specialty domain purity.
 */

const { resolveUmbrella, UMBRELLA_REGISTRY } = require('./umbrellas');
const { resolveQuerySync } = require('./universalBrain');
const { SPECIALIST_NICHES } = require('./specialists');
const { TRENDING_5_COUNTRY_NICHES } = require('./trendingNiches');
const { resolveCommodity } = require('./commodities');
const { detectIntentAndProduct, isServiceStoreMismatch, resolveIntentForUmbrellaKey, shouldRejectByCrossDomain } = require('./intentDifferentiator');
const { isUnsafeLeadOrUrl } = require('./safetyFilter');

const UNIVERSAL_NOISE_CATEGORY_RE = /\b(furniture\s*(?:maker|manufacturer|store|shop)|supermarket|grocery\s*store|kirana|atm\b|petrol\s*pump|gas\s*station|temple|church|mosque|bus\s*stop|auto\s*stand|metro\s*station|railway\s*station|jewelry\s*store|jeweller|clothing\s*store|apparel|shoe\s*store|hardware\s*(?:store|shop)|toy\s*store|canteen|cafeteria|apartment\s*building|housing\s*society|residential\s*society|training\s*cent(?:er|re)|corporate\s*office|publisher|warehouse|paint\s*store|tile\s*store|mirror\s*shop|electronics\s*store|home\s*goods\s*store|building\s*materials?\s*store|electric\s*motor\s*store|electrical\s*(?:supply\s*)?(?:store|shop)|public\s*bathroom|public\s*toilet|restroom|book\s*(?:store|shop)|stationery|sporting\s*goods|seed\s*(?:store|shop)|agricultural|auto\s*parts|car\s*wash|saw\s*mill|timber|computer\s*(?:store|shop)|mobile\s*phone\s*shop|appliance\s*store|bakery|salon|beauty\s*parlou?r)\b/i;
const PRIMARY_STRUCTURED_SOURCES = new Set(['gosom_google_maps_fast', 'gmap_direct_rpc', 'justdial_turbo', 'justdial_tls', 'yellowpages_tls', 'openstreetmap_poi']);
const CONTAINER_CATEGORY_RE = /^(?:hospital|private\s*hospital|medical\s*cent(?:er|re)|medical\s*clinic|clinic|clinics|doctor|doctors|polyclinic|healthcare|health\s*cent(?:er|re))$/i;
const HEALTHCARE_FAMILY_SET = new Set([
  'healthcare', 'dental', 'eye', 'ortho', 'ent', 'cardiology', 'oncology', 'dermatology',
  'pediatrics', 'gynecology', 'neurology', 'gastroenterology', 'urology', 'psychiatry',
  'physiotherapy', 'ayurveda', 'homeopathy', 'hospitals', 'clinics', 'diagnostics',
  'doctors', 'pharmacies', 'medical', 'nursing', 'maternity', 'ivf', 'radiology',
  'pathology', 'veterinary'
]);
const NON_MEDICAL_HEALTHCARE_NAME_RE = /\b(?:hospitals?|private\s*hospitals?|eye\s*(?:hospital|clinic|care|cent(?:er|re))|dental\s*(?:clinic|hospital|care|surgery)|dentist|orthodont\w*|diagnostics?|diagnostic\s*(?:cent(?:er|re)|lab|clinic)?|pathology|polyclinic|nursing\s*home|maternity\s*(?:home|hospital|clinic)|superspecialit?y|multi\s*specialit?y|ophthalmolog\w*|netralaya|medicity|cardiolog\w*|dermatolog\w*|gynecolog\w*|pediatric\w*|orthopedic\w*|ent\s*clinic|dialysis|blood\s*bank|clinics?)\b/i;
const HEALTHCARE_CONTACT_DOMAIN_RE = /(?:hospital|clinic|dental|diagnostic|netralaya|eyecare|pathology|medicity|polyclinic|healthcare)/i;

/**
 * Universal Domain Purity Gate applied uniformly to ALL categories.
 * - Never blocks real container-labeled Google Maps/JustDial/OSM businesses returned directly for active queries
 *   (e.g., Srikara Hospitals or Germanten Hospitals under Orthopedic Hospitals).
 * - Rejects landmark-only empty pins, explicit incompatible specialties (rejectRe), and unrelated public/retail POIs.
 */
function passesUniversalPurityGate(leadOrName, specificityOrCategory, ...rest) {
  let lead = leadOrName;
  let specificity = specificityOrCategory;

  if (typeof leadOrName === 'string') {
    lead = { name: leadOrName, category: specificityOrCategory };
    specificity = {
      strictFilterRe: rest[0],
      rejectRe: rest[1],
      intentType: rest[2],
      isProductQuery: rest[3],
      label: rest[4]
    };
  }

  if (!lead || !lead.name || isUnsafeLeadOrUrl(lead)) return false;
  const rawName = String(lead.name).trim();
  const rawCat = String(lead.category || '').trim();

  // Drop landmark/direction-only pins (e.g. "Opp: Urdu School", "Near Bus Stand", "Beside SBI ATM")
  if (/^\b(?:opp\.?|opposite|near|beside|behind|next\s+to|adjacent\s+to|in\s+front\s+of)\b/i.test(rawName)) {
    return false;
  }

  const nameWithoutLandmark = rawName
    .replace(/\b(?:opp\.?|opposite|near|beside|behind|next\s+to|adjacent\s+to|in\s+front\s+of)\b[\s\S]*$/i, '')
    .trim() || rawName;

  // Online-store noise ("Watches and goggles order online") is never a local business,
  // regardless of the searched vertical.
  if (/\b(?:order|buy|shop|book)\s+online\b/i.test(nameWithoutLandmark)) {
    return false;
  }

  // Scraped web-page titles ("magicpinhttps://... SUN COMPUTERS") are not businesses.
  if (/https?:|www\.|\bmagicpin\b|\bjustdial\b|\bsulekha\b|›|&mdash;/i.test(rawName)) {
    return false;
  }

  if (shouldRejectByCrossDomain(lead, nameWithoutLandmark, specificity)) return false;
  if (isServiceStoreMismatch(lead, specificity)) return false;

  const purityText = `${nameWithoutLandmark} ${rawCat}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Generic retail nouns (store/shop/dealer...) must never be the only reason a
  // cross-sector business passes a category filter: "Department store" and
  // "Hardware store" are not computer stores.
  const GENERIC_RETAIL_RE = /\b(?:stores?|shops?|showrooms?|dealers?|marts?|outlets?|retail|cent(?:er|re)s?|suppliers?|merchants?)\b/gi;
  const coreOf = (text) => String(text || '').replace(GENERIC_RETAIL_RE, ' ').replace(/\s+/g, ' ').trim();

  if (specificity?.isProductQuery) {
    // Category-first: when a category exists, generic/compatible categories require name confirmation too.
    if (rawCat && specificity.strictFilterRe) {
      const catCore = coreOf(rawCat) || rawCat;
      const categoryCompatible = Boolean(specificity.compatibleCategoryRe?.test(rawCat));
      const catDirectMatch = specificity.strictFilterRe.test(catCore) || specificity.strictFilterRe.test(rawCat);
      if (!catDirectMatch) {
        if (!categoryCompatible || !specificity.strictFilterRe.test(nameWithoutLandmark)) return false;
      }
    }
    if (specificity.rejectCategoryRe && rawCat && specificity.rejectCategoryRe.test(rawCat)) return false;
    if (specificity.rejectCategorySoftRe && rawCat && specificity.rejectCategorySoftRe.test(rawCat) && !specificity.strictFilterRe.test(nameWithoutLandmark)) return false;
    if (specificity.key !== 'medical_pharma_products' && !specificity.strictFilterRe?.test(nameWithoutLandmark) && /\b(?:hospital|nursing\s*home|clinic|dental|eye\s*care|diagnostic|pathology)\b/i.test(nameWithoutLandmark) && !/\b(?:computer|laptop|store|shop)\b/i.test(nameWithoutLandmark)) return false;
  }

  // Cross-Sector Veto: reject Hospitals, Clinics, Diagnostics, Dental & Eye Care from ALL non-medical queries
  // (protects against spoofed/inherited categories like "Saijyothi Eye Hospital" appearing under "Photographers").
  const isMedicalSearch = Boolean(
    specificity?.sector === 'medical'
    || specificity?.intentType === 'healthcare'
    || specificity?.key === 'medical_pharma_products'
    || HEALTHCARE_FAMILY_SET.has(specificity?.categoryFamily)
    || HEALTHCARE_FAMILY_SET.has(specificity?.key)
    || /\b(hospital|clinic|doctor|dental|dentist|eye\s*care|diagnostic|pathology|pharma|medical|medic|healthcare|health\s*care|ayurved|homeo|physio|vet|veterinary|lab|imaging|scan)\b/i.test(String(specificity?.label || lead.query || ''))
  );
  if (!isMedicalSearch) {
    const contactText = `${lead.website || ''} ${lead.email || ''}`;
    const isHealthcareNamed = NON_MEDICAL_HEALTHCARE_NAME_RE.test(nameWithoutLandmark);
    const isDoctorPrefixWithoutTarget = /^dr\.?\s+/i.test(nameWithoutLandmark) && (!specificity?.strictFilterRe || !specificity.strictFilterRe.test(nameWithoutLandmark));
    const isHealthcareDomain = HEALTHCARE_CONTACT_DOMAIN_RE.test(contactText) && (!specificity?.strictFilterRe || !specificity.strictFilterRe.test(nameWithoutLandmark));
    const isHealthcareModel = /healthcare\s*&\s*medical/i.test(String(lead.businessModel || '')) && (!specificity?.strictFilterRe || !specificity.strictFilterRe.test(nameWithoutLandmark));
    if (isHealthcareNamed || isDoctorPrefixWithoutTarget || isHealthcareDomain || isHealthcareModel) {
      return false;
    }
  }

  // Strict domain reject rule: if specificity defines rejectRe, block immediately on match
  if (specificity?.rejectRe && specificity.rejectRe.test(purityText)) {
    return false;
  }

  // Explicit Cross-Sector Veto for Financial, Investment & Angel searches
  if (specificity?.key === 'angel_investors' || specificity?.sector === 'financial') {
    const isHealthcareOrTradeMismatch = /\b(hospital|clinic|dental|dentist|eye\s*care|physiotherap\w*|health\s*care|nursing|maternity|pharmacy|chemist|diagnostic|pathology|medical|doctor|plumber|electrician|hvac|carpenter|restaurant|bakery|cafe|hotel|school|college|automotive|salon)\b/i.test(`${rawCat} ${nameWithoutLandmark}`);
    if (isHealthcareOrTradeMismatch) {
      return false;
    }
  }

  // Explicit Cross-Sector Veto for Healthcare & Medical searches: reject financial & trade noise
  if (specificity?.sector === 'medical' || specificity?.categoryFamily === 'healthcare' || specificity?.categoryFamily === 'dental' || specificity?.key === 'hospitals') {
    const isFinancialOrTradeMismatch = /\b(stock\s*broker|financial\s*consultant|mutual\s*fund|venture\s*capital|wealth\s*management|bank|atm)\b/i.test(`${rawCat} ${nameWithoutLandmark}`);
    if (isFinancialOrTradeMismatch) {
      return false;
    }
  }

  // Category-First Veto: explicit cross-sector Google Maps category mismatch for education/schools/colleges
  const isEducationMismatch = /\b(book\s*store|stationery|computer\s*(?:store|shop|training)|electronics\s*store|sporting\s*goods|saw\s*mill|seed\s*store|clothing|apparel|shoe\s*store|grocery|supermarket|beauty\s*parlou?r|salon|spa|makeup|hairdresser|playground|sports\s*ground|stadium|cricket\s*ground|training\s*cent(?:er|re)|music\s*school|dance\s*school|martial\s*arts|kung\s*fu|karate|rice\s*wholesaler|wholesal|distributor|mandi|mill)\b/i.test(rawCat);
  if (isEducationMismatch && (specificity?.key === 'schools' || specificity?.key === 'colleges' || specificity?.categoryFamily === 'schools' || specificity?.categoryFamily === 'education')) {
    return false;
  }

  // Explicit higher-education separation: if searching colleges/universities, reject K-12 schools, elementary, preschools, and daycares
  if (specificity?.key === 'colleges') {
    const isK12Mismatch = /\b(elementary\s*school|primary\s*school|middle\s*school|high\s*school|preschool|kindergarten|play\s*school|day\s*care|child\s*care|nursery\s*school)\b/i.test(`${rawCat} ${nameWithoutLandmark}`);
    if (isK12Mismatch && !/(college|university|polytechnic|institute|campus)/i.test(nameWithoutLandmark)) {
      return false;
    }
  }

  // Explicit Intermediate / Junior College separation: accept authentic +2/Junior colleges, reject high schools, play schools & cross-sector universities
  if (specificity?.key === 'intermediate_colleges') {
    const isMismatch = /\b(elementary\s*school|primary\s*school|middle\s*school|preschool|kindergarten|play\s*school|day\s*care|child\s*care|nursery|engineering\s*college|medical\s*college|law\s*college|b-school|mba\s*institute)\b/i.test(`${rawCat} ${nameWithoutLandmark}`);
    if (isMismatch && !/(intermediate|junior\s*college|\+2|plus\s*two|inter\s*college)/i.test(nameWithoutLandmark)) {
      return false;
    }
    if (!/(intermediate|junior\s*college|\+2|plus\s*two|inter\s*college|vocational\s*junior|college)/i.test(`${nameWithoutLandmark} ${rawCat}`)) {
      return false;
    }
  }

  // Explicit Degree College separation
  if (specificity?.key === 'degree_colleges') {
    const isMismatch = /\b(elementary\s*school|primary\s*school|middle\s*school|preschool|kindergarten|play\s*school|day\s*care|child\s*care|nursery)\b/i.test(`${rawCat} ${nameWithoutLandmark}`);
    if (isMismatch && !/(degree\s*college|arts\s*(&|and)\s*science|degree\s*(&|and)\s*pg)/i.test(nameWithoutLandmark)) {
      return false;
    }
    if (!/(degree|arts\s*(&|and)\s*science|degree\s*(&|and)\s*pg|b\.?sc|b\.?com|b\.?a\b|college)/i.test(`${nameWithoutLandmark} ${rawCat}`)) {
      return false;
    }
  }

  // Category-First Veto for Agro Commodities (reject building materials, hardware, electronics, vegetables, fruits, dry fruits, grocery, supermarkets)
  if (specificity?.categoryFamily === 'agro_commodity') {
    const isCommodityMismatch = /\b(building\s*materials?\s*store|hardware\s*store|dry\s*fruit\s*store|vegetable\s*(?:wholesale\s*market|shop|market)|fruits?\s*wholesaler|supermarket|grocery\s*store|wholesale\s*grocer|industrial\s*chemicals|beverage|book\s*store|shoe\s*store|clothing|salon|parlou?r|hospital|clinic)\b/i.test(rawCat);
    if (isCommodityMismatch) return false;
  }

  // Drop bare empty locality pins with no category and no phone (e.g. "Purani Haveli")
  if (!rawCat && !lead.phone && !lead.mobilePhone && lead.zone && rawName.toLowerCase() === String(lead.zone).toLowerCase()) {
    return false;
  }

  // Universal Noise Category Filter: drops blatant cross-sector retail/amenity pins on non-store searches
  const isRetailOrNoiseQuery = specificity?.key === 'retail' ||
    specificity?.categoryFamily === 'retail' ||
    specificity?.categoryFamily === 'retail_store' ||
    specificity?.isProductQuery ||
    specificity?.key === 'supermarket' ||
    specificity?.key === 'furniture' ||
    specificity?.key === 'hardware' ||
    specificity?.intentType === 'store' ||
    UNIVERSAL_NOISE_CATEGORY_RE.test(String(specificity?.label || ''));
  if (!isRetailOrNoiseQuery && rawCat && UNIVERSAL_NOISE_CATEGORY_RE.test(rawCat) && !specificity?.strictFilterRe?.test(rawCat)) {
    return false;
  }

  if (rawCat && specificity?.key && specificity.strictFilterRe && !specificity.strictFilterRe.test(rawCat)) {
    for (const u of UMBRELLA_REGISTRY) {
      if (u.key === specificity.key) continue;
      const medicalPair = new Set(['hospitals', 'clinics', 'dental']);
      if (medicalPair.has(specificity.key) && medicalPair.has(u.key)) {
        // Preserve Hospital/Clinic/Dental overlap ONLY on medical/healthcare searches when container categories match
        if (PRIMARY_STRUCTURED_SOURCES.has(lead.source) && CONTAINER_CATEGORY_RE.test(rawCat)) continue;
        continue;
      }
      const isRetailOrB2bCategory = u.key === 'retail' || u.key === 'wholesale' || u.key === 'manufacturing';
      if (u.strictFilterRe && u.strictFilterRe.test(coreOf(rawCat) || rawCat)) {
        if ((specificity.intentType === 'service' && isRetailOrB2bCategory) || !specificity.strictFilterRe.test(coreOf(nameWithoutLandmark) || nameWithoutLandmark)) {
          return false;
        }
      }
    }
  }

  // For structured primary scrapers returning container categories ("Hospital", "Clinic", "Doctor"),
  // preserve generic Hospital/Clinic leads ONLY on broad Hospitals/Clinics umbrella searches (never Dental or specialty niches).
  const isHealthcareSearch = specificity?.key === 'hospitals' || specificity?.key === 'clinics';
  if (isHealthcareSearch && PRIMARY_STRUCTURED_SOURCES.has(lead.source) && CONTAINER_CATEGORY_RE.test(rawCat)) {
    return true;
  }

  // Never include echoed matchedSubcategory here; match strictly against authentic business name + category
  if (specificity?.strictFilterRe && !specificity.strictFilterRe.test(purityText) && !specificity.strictFilterRe.test(coreOf(purityText) || purityText)) return false;

  return true;
}

const PARTICULAR_NICHE_REGISTRY = [
  // ── 1a. Implants Safeguard (bare "implants" / "implant center" MUST strictly match dental implants, never hair/breast/cochlear) ──
  {
    key: 'dental_implants_strict',
    patterns: [/\b(dental\s*implants?|implants?\s*cent(?:er|re)|^implants?$)\b/i],
    categoryFamily: 'dental',
    label: 'Dental Implants Centers',
    strictFilterRe: /(dental|dentist|tooth|teeth|oral|implantology|prosthodont)/i,
    rejectRe: /(hair\s*implant|hair\s*transplant|breast\s*implant|cochlear\s*implant|eye\s*clinic|orthopedic|maternity|veterinary)/i,
    synonyms: { default: ['Dental Implants Centers', 'Implant Dentistry & Oral Surgery', 'Full Mouth Dental Implants'] }
  },
  // ── 1b. Specific Dental Sub-Niches (e.g. 'dental clinic', 'orthodontist', 'root canal') ──
  {
    key: 'dental_niche',
    patterns: [/\b(dental\s*(?:clinic|hospital|surgery|practice|implant\w*)|orthodont\w*|endodont\w*|root\s*canal|oral\s*surgery|prosthodont\w*|zahnarztpraxis|zahnimplantat\w*|cabinet\s*dentaire|implants?\s*dentaires?)\b/i],
    categoryFamily: 'dental',
    label: 'Dental Specialty',
    strictFilterRe: /(dental|dentist|orthodont|endodont|teeth|tooth|dental\s*implant|periodont|prosthodont|oral\s*care|oral\s*surgery|dento|zahn|chirurgien\s*dentiste|cabinet\s*dentaire)/i,
    rejectRe: /(eye\s*clinic|eye\s*hospital|optician|lenskart|optical|netralaya|ophthalmolog|vision\s*care|lasik|ayurved|homeo|pediatric\s*hospital|ent\s*clinic|maternity|fertility|gynec|orthopedic|ortho\s*care|spine|psychiatry|general\s*hospital|hair\s*implant|breast\s*implant|cochlear)/i,
    synonyms: {
      IN: ['Dental Clinics & Dental Care', 'Multispeciality Dental Hospitals', 'Dental Implants & Root Canal Centers'],
      GB: ['Dental Practice', 'Dental Surgery', 'Dental Implants & Orthodontics'],
      US: ['Family Dentistry', 'Dental Practice', 'Dental Implants & Orthodontics'],
      AU: ['Dental Surgery', 'Dental Clinic & Implants', 'Orthodontics'],
      DE: ['Zahnarztpraxis', 'Zahnklinik', 'Zahnimplantate & Kieferorthopädie'],
      FR: ['Cabinet Dentaire', 'Chirurgien-Dentiste', 'Implants Dentaires'],
      default: ['Dental Clinics', 'Dental Hospitals', 'Dental Implants & Orthodontics']
    }
  },
  // ── 2. Eye & Vision Care ──
  {
    key: 'eye_hospital',
    patterns: [/\b(eye\s*(?:hospital|clinic|care|cent(?:er|re))?|netralaya\w*|ophthalmolog\w*|vision\s*care|lasik|cataract|augenklinik|ophtalmolog\w*)\b/i],
    categoryFamily: 'eye',
    label: 'Eye Hospitals & Ophthalmology',
    strictFilterRe: /(eye|netralaya|ophthalmolog|vision|lasik|cataract|cornea|augenklinik|ophtalmolog)/i,
    rejectRe: /(dental|dentist|teeth|tooth|maternity|fertility|gynec|orthopedic|ortho|bone|general\s*hospital|psychiatry|pet\s*hospital|veterinary)/i,
    synonyms: { default: ['Eye Hospitals & Laser Centers', 'Ophthalmology & Cataract Clinics', 'Eye Care Centers'] }
  },
  // ── 3. Orthopedics & Joint Care ──
  {
    key: 'orthopedic_hospital',
    patterns: [/\b(ortho|orthop[ae]dic\w*|joint\s*replacement|spine\s*(?:hospital|clinic|surgery)|arthroscop\w*|knee\s*surgery|bone\s*(?:hospital|clinic)|orthop[aä]d\w*)\b/i],
    categoryFamily: 'ortho',
    label: 'Orthopedic & Joint Hospitals',
    strictFilterRe: /(ortho|bone|joint|spine|arthroscop|knee|shoulder|orthop[aä]d)/i,
    rejectRe: /(dental|dentist|teeth|eye\s*hospital|optician|lenskart|maternity|fertility|gynec|pediatric)/i,
    synonyms: { default: ['Orthopedic & Spine Hospitals', 'Joint Replacement & Arthroscopy Clinics'] }
  },
  // ── 4. Maternity & Women Healthcare ──
  {
    key: 'maternity_clinic',
    patterns: [/\b(materni\w*|women\s*(?:hospital|care|clinic)|gynec\w*|fertilit\w*|ivf|obstetric\w*|frauenklinik)\b/i],
    categoryFamily: 'maternity',
    label: 'Maternity & Women Care Hospitals',
    strictFilterRe: /(materni|women|gynec|fertilit|ivf|obstetric|frauenklinik)/i,
    rejectRe: /(dental|dentist|eye\s*hospital|optician|ortho|bone|spine)/i,
    synonyms: { default: ['Maternity & Fertility Hospitals', 'Women Care & Gynecology Hospitals'] }
  },
  // ── 5. Pediatrics & Child Healthcare ──
  {
    key: 'pediatric_hospital',
    patterns: [/\b(p[ae]diatr\w*|children\s*(?:hospital|clinic)|child\s*specialist|neonat\w*|kinderklinik)\b/i],
    categoryFamily: 'pediatric',
    label: 'Children & Pediatric Hospitals',
    strictFilterRe: /(p[ae]diatr|child|neonat|infant|kinderklinik)/i,
    rejectRe: /(geriatric|eye\s*hospital|optician|dental|dentist)/i,
    synonyms: { default: ['Children & Pediatric Hospitals', 'Neonatal & Child Care Clinics'] }
  },
  // ── 6. Cardiac, Oncology, Neuro, ENT, Gastro, Urology Specific Hospitals ──
  {
    key: 'cardiac_hospital',
    patterns: [/\b(cardiac|cardiolog\w*|heart\s*(?:hospital|cent(?:er|re)|institute)|herzzentrum)\b/i],
    categoryFamily: 'cardiac',
    label: 'Cardiac & Heart Hospitals',
    strictFilterRe: /(cardiac|cardio|heart|vascular|herzzentrum)/i,
    rejectRe: /(dental|dentist|optician|eye\s*hospital|veterinary)/i,
    synonyms: { default: ['Cardiac & Heart Hospitals', 'Cardiology Institutes'] }
  },
  {
    key: 'oncology_hospital',
    patterns: [/\b(oncolog\w*|cancer\s*(?:hospital|cent(?:er|re)|institute))\b/i],
    categoryFamily: 'oncology',
    label: 'Cancer & Oncology Hospitals',
    strictFilterRe: /(oncolog|cancer|tumor|radiotherapy|chemotherapy)/i,
    rejectRe: /(dental|dentist|optician|eye\s*hospital|veterinary)/i,
    synonyms: { default: ['Cancer & Oncology Hospitals', 'Radiation & Medical Oncology Centers'] }
  },
  {
    key: 'ent_hospital',
    patterns: [/\b(\bent\b|ear\s*nose\s*throat|hno[\s-]*klinik)\b/i],
    categoryFamily: 'ent',
    label: 'ENT Hospitals & Clinics',
    strictFilterRe: /(\bent\b|ear|nose|throat|head\s*&\s*neck|audiolog|hno)/i,
    rejectRe: /(dental|dentist|optician|maternity|veterinary)/i,
    synonyms: { default: ['ENT, Head & Neck Hospitals', 'Ear, Nose & Throat Clinics'] }
  },
  // ── 7. Specific Multi-Speciality / Super-Speciality / General Hospital Queries ──
  {
    key: 'multispeciality_hospital',
    patterns: [/\b(multi[\s-]*special\w*\s*hospital\w*|super[\s-]*special\w*\s*hospital\w*|general\s*hospital\w*|trauma\s*(?:care\s*)?hospital\w*)\b/i],
    categoryFamily: 'hospital_specific',
    label: 'Multi-Speciality & General Hospitals',
    strictFilterRe: /(hospital|medical\s*cent(?:er|re)|healthcare|nursing\s*home|trauma|super\s*special|multi\s*special)/i,
    rejectRe: /(optician|lenskart|spectacle|eyewear|\bopticals\b|apollo\s*pharmacy|medical\s*store|pet\s*hospital|animal\s*hospital|veterinary)/i,
    synonyms: { default: ['Multi-Speciality Hospitals', 'Super Speciality Hospitals', 'General Hospitals', 'Trauma & Emergency Hospitals'] }
  },
  // ── 8. Plumbing Service Trades (All 11 Countries — strictly service contractors, never stores/suppliers) ──
  {
    key: 'plumbing_trades',
    patterns: [/\b(plumb\w*|pipe\s*(?:repair|fitter|leak\w*)|drain\w*|leak\w*\s*(?:repair|detection)|boiler\s*(?:repair|service)|gas\s*safe|sewer|septic\s*tank\s*clean\w*|plombier\w*|klempner)\b/i],
    categoryFamily: 'plumbing',
    label: 'Plumbers & Plumbing Contractors',
    strictFilterRe: /\b(plumb\w*|plambar|plambing|pipe\s*(?:repair|fitter|fitting|leak\w*|work\w*)|drain\w*|sewer\w*|septic|leak\w*|water\s*leak\w*|boiler|gas\s*safe|rooter|water\s*works|sanitary\s*(?:inspection|service|contractor|fitting)|plombier\w*|canalisation|klempner|heizung|rohrreinig\w*)\b/i,
    rejectRe: /\b(real\s*estate|builder|apartment\s*(?:building|complex)|housing\s*society|hospital|clinic|dental|dentist|optician|beauty\s*salon|barber|lawyer|restaurant|hotel|training\s*cent\w*|artist|publisher|warehouse|corporate\s*office|electrician\w*|electrical\s*(?:shop|repair|install\w*|engineer|supply|product\w*)|appliance\s*repair|motor\s*repair|machine\s*repair|water\s*purifier|air\s*conditioning|house\s*painter\w*|paint\s*store|tile\s*(?:store|dealer|contractor|fixing)|mirror\s*shop|waterproof\w*|drilling\s*contractor|well\s*drilling|borewell\w*|water\s*tank\w*|pump\s*(?:supplier|dealer|repair)|water\s*pump|submersible|sanitary\s*ware|bathroom\s*(?:supply|fitting|accessory)|pipe\s*(?:supplier|dealer|wholesaler)|geyser|grouting|design\s*engineer|mep\s*design|civil\s*contractor|general\s*contractor|home\s*health|home\s*help|hardware|building\s*material\w*|wholesaler\w*|manufacturer\w*|supplier\w*|dealer\w*|showroom\w*|tools\s*on\s*rent|public\s*bathroom|public\s*toilet|restroom)\b|(?:تركيبات\s*كهربائية|كهربائي|متجر\s*مستلزمات)/i,
    synonyms: {
      IN: [
        'Plumbers', 'Plumbing Contractors', 'Emergency Plumbing Services',
        'Drainage & Septic Tank Cleaning', 'Water Leak Detection Services',
        'Bathroom & Kitchen Pipe Fitting'
      ],
      US: [
        'Plumbers', 'Emergency Plumbing & Rooter', 'Drain Cleaning & Hydro Jetting',
        'Water Heater & Tankless Repair', 'Sewer Line & Trenchless Repair',
        'Commercial Plumbing Contractors'
      ],
      CA: [
        'Plumbers', 'Emergency Plumbing & Rooter', 'Drain Cleaning & Hydro Jetting',
        'Water Heater & Boiler Repair', 'Commercial Plumbing Contractors'
      ],
      GB: [
        'Plumbers & Heating Engineers', 'Gas Safe Boiler Repair',
        'Emergency Drainage & Blocked Drains', 'Bathroom Fitters & Plumbing',
        'Commercial Plumbing Contractors'
      ],
      AU: [
        'Licensed Plumbers & Gasfitters', 'Blocked Drains & Hydro-Jetting',
        'Hot Water System Specialists', 'Roof Plumbing & Stormwater',
        'Commercial Plumbing Contractors'
      ],
      AE: ['Plumbing Contractors & Maintenance', 'MEP Plumbing Services', 'Drainage & Pipe Repair', 'Emergency Leak Repair'],
      default: ['Plumbers', 'Emergency Plumbing & Drain Repair', 'Water Heater & Boiler Service', 'Commercial Plumbing Contractors']
    }
  },
  // ── 8b. Borewell & Water Pump Repair Services ──
  {
    key: 'borewell_pump_repair',
    patterns: [/\b(borewell\w*|submersible\s*pump\s*repair|water\s*pump\s*repair|motor\s*winding)\b/i],
    categoryFamily: 'plumbing',
    label: 'Borewell & Water Pump Repair Services',
    strictFilterRe: /\b(borewell|submersible|water\s*pump|pump\s*repair|motor\s*winding|drilling)\b/i,
    rejectRe: /\b(supplier|dealer|wholesaler|store|shop|showroom|hospital|clinic|dental|lawyer)\b/i,
    synonyms: {
      IN: ['Borewell & Submersible Pump Repair', 'Water Pump Repair & Winding Services', 'Borewell Drilling Contractors'],
      US: ['Well Pump Repair Services', 'Submersible Pump Service Contractors'],
      GB: ['Water Pump & Borehole Engineers', 'Booster Pump Repair Services'],
      AU: ['Bore Pump Repair & Service', 'Submersible Water Pump Technicians'],
      AE: ['Water Booster Pump Repair', 'MEP Submersible Pump Maintenance'],
      default: ['Water Pump Repair & Service', 'Submersible Pump Technicians']
    }
  },
  // ── 8c. Geyser & Appliance Repair Services ──
  {
    key: 'geyser_appliance_repair',
    patterns: [/\b(geyser\s*repair|water\s*heater\s*repair|appliance\s*repair|washing\s*machine\s*repair)\b/i],
    categoryFamily: 'appliances',
    label: 'Geyser & Home Appliance Repair Services',
    strictFilterRe: /\b(geyser|water\s*heater|appliance\s*repair|washing\s*machine|refrigerator\s*repair|microwave\s*repair)\b/i,
    rejectRe: /\b(dealer|supplier|store|showroom|wholesaler|hospital|clinic|lawyer)\b/i,
    synonyms: {
      IN: ['Geyser & Water Heater Repair', 'Washing Machine & Fridge Repair', 'Home Appliance Service Centers'],
      US: ['Appliance Repair Services', 'Water Heater Repair Technicians'],
      GB: ['Domestic Appliance Repair Engineers', 'Boiler & Water Heater Repair'],
      AU: ['Hot Water & Appliance Repair', 'Whitegoods Repair Technicians'],
      AE: ['Home Appliance & Water Heater Repair', 'Kitchen Appliance Maintenance'],
      default: ['Home Appliance Repair Services', 'Water Heater Repair Technicians']
    }
  },
  // ── 8d. Company Formation, PRO & Business Setup Services ──
  {
    key: 'business_formation_pro',
    patterns: [/\b(company\s*(?:formation|setup)|business\s*setup|pro\s*services|free[\s-]*zone(?:\s*(?:company|business)\s*(?:setup|formation))?|gst\s*registration|roc\s*filing)\b/i],
    categoryFamily: 'corporate',
    label: 'Company Formation & Corporate PRO Services',
    strictFilterRe: /\b(formation|business\s*setup|pro\s*service|freezone|licensing|corporate\s*service|registration|company\s*secretary)\b/i,
    rejectRe: /\b(hospital|clinic|plumber|electrician|restaurant|hotel|store|shop)\b/i,
    synonyms: {
      IN: ['Company Registration & ROC Consultants', 'GST & Startup Compliance Firms', 'MSME & Trademark Consultants'],
      US: ['LLC & Corporate Formation Services', 'Registered Agent & Business Licensing'],
      GB: ['Company Formation Agents', 'Corporate Secretarial & Compliance Firms'],
      AU: ['ASIC Company Registration Agents', 'Business Setup & ABN Advisors'],
      AE: ['Dubai & Abu Dhabi PRO Services', 'Freezone & Mainland Business Setup', 'DED Licensing & Golden Visa Consultants'],
      default: ['Company Formation Consultants', 'Business Licensing & PRO Services']
    }
  },
  // ── 9. Electrical & Solar ──
  {
    key: 'electrical_trades',
    patterns: [/\b(electr\w*(?!.*goods|.*store|.*shop|.*dealer|.*vehicle)|spark(?:y|ies)|wiring|switchboard|inverter\s*repair|ups\s*repair|solar\s*installer|elektrik\w*|électricien\w*)\b/i],
    categoryFamily: 'electrical',
    label: 'Electricians & Electrical Contractors',
    strictFilterRe: /(electr|wiring|circuit|switchboard|inverter|generator|transformer|elektro|électricien)/i,
    rejectRe: /(plumb|pipe|drain|roof|paint|carpet|beauty\s*salon)/i,
    synonyms: {
      IN: ['Electricians', 'Electrical Contractors', 'Inverter & UPS Battery Repair', 'House Wiring & Switchboard Repair', 'Generator & Transformer Maintenance'],
      US: ['Licensed Electricians', 'Commercial Electrical Contractors', 'Electrical Panel & Rewiring', 'EV Charger Installation', 'Emergency Electricians'],
      GB: ['NICEIC Electricians', 'Domestic Rewiring & Consumer Units', 'Commercial Electrical Contractors', 'EV Charger Installers'],
      AU: ['Licensed Master Electricians', 'Switchboard & Rewiring Specialists', '24/7 Emergency Electricians', 'EV Charger Installers'],
      AE: ['DEWA Approved Electrical Contractors', 'MEP Electrical Maintenance', 'Switchgear & Cabling Contractors'],
      default: ['Licensed Electrical Contractors', 'Residential & Commercial Electricians', 'Wiring & EV Charger Installers']
    }
  },
  // ── 10. HVAC, Roofing, Pest Control, Cleaning, Painting, Solar ──
  {
    key: 'hvac_trades',
    patterns: [/\b(hvac|air\s*conditioning|ac\s*(?:repair|service|installation|duct\s*clean\w*)|duct\s*clean\w*|aircon|heating\s*contractor|chiller\w*)\b/i],
    categoryFamily: 'hvac',
    label: 'HVAC & Air Conditioning Contractors',
    strictFilterRe: /(hvac|air\s*condition|\bac\b|aircon|cooling|heating|furnace|duct|chiller|ventilation|refrigerat)/i,
    rejectRe: /(beauty\s*salon|dental|hospital|lawyer)/i,
    synonyms: {
      IN: ['AC Repair & Service', 'Split & Window AC Installation', 'HVAC & VRF Commercial Contractors', 'Cold Storage & Chiller Repair'],
      US: ['HVAC Contractors', 'Air Conditioning Repair & Service', 'Heating & Furnace Repair', 'Duct Cleaning & Ventilation'],
      GB: ['Air Conditioning Engineers', 'Commercial HVAC & Heat Pump Contractors', 'Ventilation & Chiller Engineers'],
      AU: ['Air Conditioning Installers & Repair', 'Ducted HVAC Specialists', 'Commercial Refrigeration & Cooling'],
      AE: ['AC Maintenance & Duct Cleaning', 'HVAC Chillers & VRF Contractors', 'District Cooling Maintenance'],
      default: ['HVAC Contractors', 'Air Conditioning Repair & Service', 'Heating & Ventilation Contractors']
    }
  },
  {
    key: 'roofing_trades',
    patterns: [/\b(roof\w*|gutter|shingle|fascia|waterproofing|terrace\s*leak|dachdecker\w*|couvreur\w*)\b/i],
    categoryFamily: 'roofing',
    label: 'Roofing & Waterproofing Contractors',
    strictFilterRe: /(roof|gutter|shingle|fascia|waterproof|damp\s*proof|leak|epoxy|dachdecker|couvreur|étanchéité)/i,
    rejectRe: /(electr|flooring|carpet|beauty\s*salon)/i,
    synonyms: {
      IN: ['Waterproofing Contractors', 'Terrace & Roof Leakage Repair', 'Roofing Sheet & Shed Contractors', 'Epoxy Grouting & Damp Proofing'],
      US: ['Residential Roofing Contractors', 'Commercial Flat Roofing', 'Storm Damage & Gutter Repair'],
      GB: ['Roofing Contractors & Roofers', 'Flat Roof & Leadwork Specialists', 'Damp Proofing & Gutter Repair'],
      AU: ['Metal & Tile Roofers', 'Roof Restoration & Gutter Guards', 'Waterproofing & Membrane Contractors'],
      AE: ['Roof Waterproofing Contractors', 'Terrace Thermal & Leak Insulation', 'Industrial Roofing & Cladding'],
      default: ['Roofing Contractors & Roof Repair', 'Commercial & Residential Roofing', 'Waterproofing & Gutter Specialists']
    }
  },
  {
    key: 'pest_control',
    patterns: [/\b(pest\s*control|termite|cockroach|rodent|fumigation|exterminator|bed\s*bug)\b/i],
    categoryFamily: 'pest_control',
    label: 'Pest Control & Termite Services',
    strictFilterRe: /(pest|termite|cockroach|rodent|fumigat|exterminat|bed\s*bug|mosquito|sanitiz)/i,
    rejectRe: /(hospital|clinic|restaurant|hotel)/i,
    synonyms: {
      IN: ['Pest Control Services', 'Termite Treatment & Anti-Termite', 'Cockroach & Bed Bug Control', 'Rodent & Mosquito Fogging'],
      US: ['Pest Control & Exterminators', 'Termite Inspection & Treatment', 'Commercial Wildlife & Rodent Removal'],
      GB: ['BPCA Pest Control Services', 'Rodent & Wasp Nest Removal', 'Commercial Pest Management'],
      AU: ['Licensed Pest & Termite Control', 'Pre-Purchase Timber Pest Inspections', 'Cockroach & Spider Treatment'],
      AE: ['Dubai Municipality Approved Pest Control', 'Termite & Bed Bug Control', 'Commercial Sanitization & Fumigation'],
      default: ['Pest Control Services', 'Termite Inspection & Treatment', 'Commercial Exterminators']
    }
  },
  {
    key: 'cleaning_services',
    patterns: [/\b(cleaning\s*service|deep\s*cleaning|housekeeping|janitorial|sofa\s*cleaning|carpet\s*cleaning|facility\s*management|(?:airbnb|short[\s-]*stay|bond|end\s*of\s*lease|vacate|pool)\s*clean\w*|pressure\s*wash\w*|power\s*wash\w*)\b/i],
    categoryFamily: 'cleaning',
    label: 'Deep Cleaning & Facility Services',
    strictFilterRe: /(clean|housekeep|janitor|facility|carpet|sofa|maid|sanitiz|tank\s*clean|pressure\s*wash|power\s*wash)/i,
    rejectRe: /(dry\s*clean\s*clothes|laundry\s*only|hospital)/i,
    synonyms: {
      IN: ['Home Deep Cleaning Services', 'Office & Commercial Housekeeping', 'Water Tank & Sump Cleaning', 'Sofa & Carpet Cleaning'],
      US: ['Commercial Janitorial & Office Cleaning', 'Residential Deep Cleaning', 'Carpet & Upholstery Cleaning'],
      GB: ['Commercial Office Cleaning', 'End of Tenancy & Deep Cleaning', 'Carpet & Oven Cleaning Services'],
      AU: ['Commercial & Strata Cleaning', 'Bond & End of Lease Cleaning', 'Carpet & Water Tank Cleaning'],
      AE: ['Deep Villa & Apartment Cleaning', 'Water Tank Cleaning & Disinfection', 'Commercial Facility Management'],
      default: ['Commercial Cleaning & Janitorial', 'Residential Deep Cleaning', 'Carpet & Upholstery Cleaning']
    }
  },
  {
    key: 'solar_energy',
    patterns: [/\b(solar|photovoltaic|rooftop\s*solar|solar\s*panel|solar\s*water\s*heater)\b/i],
    categoryFamily: 'solar',
    label: 'Solar EPC & Renewable Energy',
    strictFilterRe: /(solar|photovoltaic|pv\b|inverter|renewable|battery\s*storage)/i,
    rejectRe: /(beauty|salon|hospital)/i,
    synonyms: {
      IN: ['Solar EPC Contractors', 'Rooftop Solar Installers', 'Solar Water Heater Installers', 'Commercial Solar Systems'],
      US: ['Residential Solar Installers', 'Commercial Solar EPC', 'Solar Battery & Backup Systems'],
      GB: ['MCS Accredited Solar PV Installers', 'Solar Battery Storage Installers', 'Commercial Rooftop Solar'],
      AU: ['CEC Accredited Solar Installers', 'Rooftop Solar & Home Battery Systems', 'Commercial Solar Energy'],
      AE: ['DEWA Shams Solar Contractors', 'Commercial Solar EPC', 'Solar Water Heating Systems'],
      default: ['Residential Solar Installers', 'Commercial Solar Contractors', 'Solar Energy & Battery Storage']
    }
  },
  // ── 11. Legal Niches ──
  {
    key: 'personal_injury',
    patterns: [/\b(personal\s*injury|accident\s*lawyer|car\s*accident|slip\s*and\s*fall)\b/i],
    categoryFamily: 'legal',
    label: 'Personal Injury Law',
    strictFilterRe: /(personal\s*injury|accident|slip\s*and\s*fall|catastrophic|injury\s*law)/i,
    rejectRe: /(divorce|family\s*law|corporate\s*tax|estate\s*planning)/i,
    synonyms: { default: ['Personal Injury Law Firms', 'Accident Trial Lawyers'] }
  },
  {
    key: 'divorce_family',
    patterns: [/\b(divorce|family\s*law|child\s*custody|matrimonial)\b/i],
    categoryFamily: 'legal',
    label: 'Divorce & Family Law',
    strictFilterRe: /(divorce|family\s*law|child\s*custody|matrimonial)/i,
    rejectRe: /(personal\s*injury|accident|corporate\s*tax|criminal)/i,
    synonyms: { default: ['Family Law & Divorce Attorneys', 'Child Custody Advocates'] }
  },
  // ── 12. Educational Disciplinary Particular Niches ──
  {
    key: 'intermediate_colleges',
    patterns: [/\b(intermediate\s*college\w*|junior\s*college\w*|inter\s*college\w*|\+2\s*college\w*|plus\s*two\s*college\w*)\b/i],
    categoryFamily: 'education',
    label: 'Intermediate & Junior Colleges (+2)',
    strictFilterRe: /(intermediate|junior\s*college|\+2|plus\s*two|inter\s*college)/i,
    rejectRe: /(primary\s*school|elementary|kindergarten|preschool|play\s*school|daycare|nursery|engineering\s*college|medical\s*college|law\s*college|mba|b-school)/i,
    synonyms: {
      IN: [
        'Intermediate Colleges',
        'Junior Colleges',
        '+2 Junior Colleges',
        'Intermediate College for Girls',
        'Intermediate College for Boys',
        'MPC & BiPC Intermediate Colleges',
        'Intermediate Residential Colleges'
      ],
      default: [
        'Junior Colleges',
        'Community Colleges',
        'Higher Secondary Colleges',
        'Pre-University Colleges'
      ]
    }
  },
  {
    key: 'degree_colleges',
    patterns: [/\b(degree\s*college\w*|arts\s*(?:&|and)\s*science\s*college\w*|degree\s*(?:&|and)\s*pg\s*college\w*)\b/i],
    categoryFamily: 'education',
    label: 'Degree Colleges (Arts, Science & Commerce)',
    strictFilterRe: /(degree\s*college|arts\s*(&|and)\s*science|degree\s*(&|and)\s*pg|b\.?sc|b\.?com|b\.?a\s*college)/i,
    rejectRe: /(primary\s*school|elementary|kindergarten|preschool|play\s*school|daycare|nursery)/i,
    synonyms: {
      IN: [
        'Degree Colleges',
        'Degree College for Women',
        'Degree College for Men',
        'Govt Degree Colleges',
        'Degree & PG Colleges',
        'B.Sc, B.Com & B.A Degree Colleges'
      ],
      default: [
        'Degree Colleges',
        'Undergraduate Degree Colleges',
        'Arts & Science Colleges',
        'Degree Colleges for Women'
      ]
    }
  },
  {
    key: 'engineering_colleges',
    patterns: [/\b(engineering\s*college\w*|polytechnic\s*(?:college|institute)\w*|b\.?tech\s*college\w*)\b/i],
    categoryFamily: 'education',
    label: 'Engineering & Technology Colleges',
    strictFilterRe: /(engineering|technology\s*institute|polytechnic|b\.?tech|m\.?tech|institute\s*of\s*technology)/i,
    rejectRe: /(primary\s*school|elementary|preschool|intermediate\s*college|junior\s*college)/i,
    synonyms: {
      IN: [
        'Engineering Colleges',
        'B.Tech & M.Tech Engineering Colleges',
        'Autonomous Engineering Colleges',
        'Polytechnic & Diploma Institutes',
        'Computer Science & IT Institutes'
      ],
      default: [
        'Engineering Colleges',
        'Colleges of Technology',
        'Polytechnic Institutes'
      ]
    }
  },
  {
    key: 'medical_colleges',
    patterns: [/\b(medical\s*college\w*|nursing\s*college\w*|pharmacy\s*college\w*|mbbs\s*college\w*)\b/i],
    categoryFamily: 'education',
    label: 'Medical, Nursing & Pharmacy Colleges',
    strictFilterRe: /(medical\s*college|nursing\s*college|pharmacy\s*college|dental\s*college|mbbs|medical\s*institute)/i,
    rejectRe: /(primary\s*school|elementary|preschool|intermediate\s*college|junior\s*college)/i,
    synonyms: {
      IN: [
        'Medical Colleges & Hospitals',
        'Govt Medical Colleges',
        'Private Medical Teaching Hospitals',
        'Nursing & Paramedical Colleges',
        'Dental & Pharmacy Medical Colleges'
      ],
      default: [
        'Medical Colleges',
        'Teaching Hospitals',
        'Nursing Colleges'
      ]
    }
  },
  {
    key: 'coaching_tuition',
    patterns: [/\b(coachings?(?:\s*(?:cent(?:er|re)s?|institutes?|classes?|academ(?:y|ies)))?|tuitions?(?:\s*(?:cent(?:er|re)s?|classes?))?|tutorials?|(?:iit|jee|neet|upsc|appsc|ssc|bank|ielts|gre|gmat)\s*(?:coaching|institute|academy|prep)|test\s*prep(?:aration)?)\b/i],
    categoryFamily: 'education',
    label: 'Coaching, Tuition & Exam Prep Centers',
    strictFilterRe: /\b(coachings?|tuitions?|tutorials?|jee|neet|upsc|appsc|ssc|ielts|gre|gmat|competitive\s*exam|test\s*prep\w*|study\s*cent(?:er|re)s?|career\s*institutes?|allen\b|aakash|fiitjee|byju|vedantu|time\s*institute|kumon|kaplan|princeton\s*review)\b/i,
    rejectRe: /\b(primary\s*school|elementary\s*school|preschool|kindergarten|play\s*school|daycare|nursery|computer\s*(?:store|shop|hardware)|laptop|hospital|clinic|dental|driving\s*school|dance\s*school|pharmacy|restaurant|hotel|shopping\s*mall)\b/i,
    synonyms: {
      IN: ['IIT-JEE & NEET Coaching Centers', 'Civil Services & UPSC Coaching', 'Bank, SSC & Railway Coaching', 'Degree & Junior College Tuitions', 'IELTS, GRE & Spoken English Coaching'],
      US: ['SAT, ACT & Test Prep Centers', 'Academic Tutoring & Learning Centers', 'MCAT, LSAT & GMAT Prep Institutes', 'Coding & Exam Prep Academies'],
      GB: ['11+ & GCSE Tuition Centres', 'A-Level & Oxbridge Prep Tutors', 'GAMSAT, UCAT & IELTS Prep Centres'],
      AU: ['HSC, VCE & NAPLAN Tutoring Centres', 'GAMSAT, UCAT & Selective School Coaching', 'University Academic Tuition Centres'],
      AE: ['IELTS, SAT & EmSAT Coaching Centers', 'British & IB Curriculum Tuition Centers', 'Medical, Engineering & Professional Exam Prep'],
      default: ['Competitive Exam Coaching Centers', 'Academic Tuition & Tutoring Centers', 'Test Prep & Language Coaching']
    }
  },
  // ── 13. Sovereign Market Regional Specialties (AE, AU, SG) ──
  {
    key: 'ae_typing_pro',
    patterns: [/\b(typing\s*cent(?:er|re)s?|amer\s*cent(?:er|re)s?|tasheel(?:\s*cent(?:er|re)s?)?|tadbeer|document\s*clearing|golden\s*visa(?:\s*typing)?)\b/i],
    categoryFamily: 'corporate',
    label: 'Typing Centers, PRO & Document Clearing',
    strictFilterRe: /(typing|amer\b|tasheel|tadbeer|pro\s*service|document\s*clear|business\s*cent|visa\s*service|attestation)/i,
    rejectRe: /(hospital|clinic|restaurant|hotel|supermarket|hypermarket|school|plumber|electrician)/i,
    synonyms: {
      AE: ['Typing Centers & Document Clearing', 'PRO Services & Business Setup', 'Amer, Tasheel & Visa Typing Centers', 'Corporate Attestation & Translation'],
      default: ['Document Clearing & Business Centers', 'PRO & Visa Services']
    }
  },
  {
    key: 'au_panel_beaters',
    patterns: [/\b(panel\s*beaters?|smash\s*repairs?|crash\s*repairs?|auto\s*body\s*repair\w*)\b/i],
    categoryFamily: 'automotive',
    label: 'Panel Beaters, Smash & Collision Repairs',
    strictFilterRe: /(panel\s*beat|smash\s*repair|crash\s*repair|auto\s*body|collision|dent|spray\s*paint|car\s*repair|body\s*shop)/i,
    rejectRe: /(supermarket|department\s*store|hospital|clinic|pharmacy|restaurant|driving\s*school)/i,
    synonyms: {
      AU: ['Panel Beaters & Smash Repairs', 'Insurance Collision & Hail Repairers', 'Auto Body & Spray Painting Workshops'],
      GB: ['Crash Repair & Body Shops', 'Accident & Dent Repair Centres'],
      default: ['Auto Body & Collision Repair Shops', 'Panel Beaters & Dent Painting']
    }
  },
  {
    key: 'sg_hdb_renovation',
    patterns: [/\b(hdb\s*renovation\w*|bto\s*renovation\w*|condo\s*renovation\w*)\b/i],
    categoryFamily: 'renovation',
    label: 'HDB & Condo Renovation Contractors',
    strictFilterRe: /(renovation|interior|hdb|bto|carpentry|contractor|fit[\s-]*out|design)/i,
    rejectRe: /(hospital|clinic|restaurant|hotel|supermarket|school)/i,
    synonyms: {
      SG: ['HDB Registered Renovation Contractors', 'BTO & Condo Interior Renovation', 'Commercial Fit-Out Contractors'],
      default: ['Home Renovation & Interior Contractors', 'Commercial Fit-Out Contractors']
    }
  },
  ...TRENDING_5_COUNTRY_NICHES
];

const ENTITY_TERM_RE = /^(near|with|best|top|service|services|center|centre|company|companies|care|clinic|clinics|hospital|hospitals|store|stores|shop|shops|dealer|dealers|supplier|suppliers|merchant|merchants|distributor|distributors|contractor|contractors|wholesale|wholesaler|wholesalers)$/i;
const CONTAINER_NOUN_TOKENS = new Set([
  'school', 'schools', 'college', 'colleges', 'institute', 'institutes', 'academy', 'academies',
  'hotel', 'hotels', 'lab', 'labs', 'club', 'clubs', 'center', 'centre', 'centers', 'centres',
  'clinic', 'clinics', 'hospital', 'hospitals', 'store', 'stores', 'shop', 'shops',
  'park', 'parks', 'kitchen', 'kitchens', 'agency', 'agencies', 'studio', 'studios',
  'farm', 'farms', 'mill', 'mills', 'class', 'classes', 'firm', 'firms'
]);

function buildCustomDomainFilters(lower = '') {
  const clauses = String(lower || '')
    .split(/\s*(?:&|\/|\band\b|,)\s*/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const domainTokens = [];
  for (const clause of clauses) {
    const normalizedClause = clause.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const rawWords = normalizedClause.split(/\s+/).map((w) => w.replace(/[^a-z0-9]/g, '')).filter(Boolean);
    for (const w of rawWords) {
      if (w.length < 3 && !/^(?:ca|it|ac|ev|tv|hr|ai|pr|dj)$/i.test(w)) continue;
      if (!ENTITY_TERM_RE.test(w)) domainTokens.push(w);
    }
  }

  const toStem = (w) => {
    if (w.length === 2) return `\\b${w}\\b`;
    const stripped = w.replace(/(?:ing|ers?|ies|ed|s)$/i, '');
    return (stripped.length >= 3 ? stripped : w).slice(0, 6).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  };

  const uniqueTokens = Array.from(new Set(domainTokens));
  const qualifierTokens = uniqueTokens.filter((w) => !CONTAINER_NOUN_TOKENS.has(w));
  const containerTokens = uniqueTokens.filter((w) => CONTAINER_NOUN_TOKENS.has(w));
  const hasModifiedContainer = clauses.length === 1 && qualifierTokens.length >= 1 && containerTokens.length >= 1;

  const uniqueStems = [];
  for (const w of (hasModifiedContainer ? qualifierTokens : uniqueTokens)) {
    uniqueStems.push(toStem(w));
    if (w === 'ca') uniqueStems.push('chartered\\s*account', 'audit', 'tax');
    if (w.startsWith('semiconductor')) uniqueStems.push('semi');
  }
  if (hasModifiedContainer && /\bbusiness\b/i.test(lower) && /\bschools?\b/i.test(lower)) {
    uniqueStems.push('mba', 'pgdm', 'b[\\s-]*school', 'managem', 'commer');
  }
  const stems = uniqueStems.length > 0 ? uniqueStems : ['commercial'];
  const customFilter = new RegExp(stems.map((s) => `(?:${s})`).join('|'), 'i');

  let sectorRejectRe = null;
  const isChemicalPaintQuery = /\b(?:paints?|waterproof\w*|chemic\w*|coatings?\b|hardware\b|tiles?\b|marble\b|granite\b|cement\b|steel\b)/i.test(lower);
  if (isChemicalPaintQuery) {
    sectorRejectRe = /\b(book\s*(?:store|shop)|stationery|computer|laptop|mobile\s*phone|electronics\s*store|saw\s*mill|timber|seed\s*store|fertilizer|pesticide|pharmacy|chemist|dental|hospital|clinic|doctor|jewell?er|clothing|apparel|shoe\s*store|bakery|restaurant|hotel)\b/i;
  } else if (hasModifiedContainer && containerTokens.some((t) => /^schools?$/i.test(t)) && !/\b(high|primary|elementary|pre|play|montessori|cbse|icse|public|international)\b/i.test(lower)) {
    sectorRejectRe = /\b(kindergarten|preschool|pre[\s-]*school|play\s*school|montessori|elementary\s*school|primary\s*school|high\s*school|highschool|junior\s*college|nursery\s*school|cbse|icse)\b/i;
  }

  return { stems, customFilter, sectorRejectRe, isChemicalPaintQuery };
}

function classifyQuery(query, countryCode = 'IN') {
  const code = String(countryCode || 'IN').toUpperCase();
  const clean = String(query || '').trim();
  const lower = clean.toLowerCase();
  const intent = detectIntentAndProduct(clean, code);

  // 1. Check Exhaustive Generic Umbrella Registry FIRST
  const umbrella = resolveUmbrella(clean, code);
  if (umbrella) {
    return {
      ...umbrella,
      intentType: resolveIntentForUmbrellaKey(umbrella.key),
      businessModelLabel: intent.businessModelLabel
    };
  }

  // 2. Check Product -> Related Stores / Showrooms / Malls BEFORE generic service trades
  if (intent.matchedProduct) {
    const mp = intent.matchedProduct;
    return {
      key: mp.key,
      isGeneric: false,
      isParticular: true,
      isProductQuery: true,
      isLeafQuery: Boolean(mp.isLeafQuery),
      intentType: 'store',
      businessModelLabel: 'Product Store / Showroom',
      mode: mp.isLeafQuery ? 'direct_leaf' : 'product_store_purity',
      expansionMode: mp.isLeafQuery ? 'leaf' : 'expanded',
      label: mp.label,
      categoryFamily: 'retail_store',
      countryCode: code,
      strictFilterRe: mp.strictFilterRe || null,
      compatibleCategoryRe: mp.compatibleCategoryRe || null,
      rejectRe: mp.rejectRe || /(repair\s*only|freelance\s*technician|hospital|clinic|lawyer)/i,
      rejectCategoryRe: mp.rejectCategoryRe || null,
      rejectCategorySoftRe: mp.rejectCategorySoftRe || null,
      subvectors: mp.subvectors
    };
  }

  // 3. Check All 16 Medical Specialist & Trade Service Niches
  for (const niche of [...SPECIALIST_NICHES, ...PARTICULAR_NICHE_REGISTRY]) {
    if (niche.patterns.some((p) => p.test(lower))) {
      const syns = (niche.synonyms[code]) || ((code === 'IE' || code === 'AU' || code === 'NZ') && niche.synonyms.GB) || niche.synonyms.default;
      return {
        key: niche.key,
        isGeneric: false,
        isParticular: true,
        intentType: intent.intentType === 'b2b' ? 'b2b' : (niche.intentType || intent.intentType || 'service'),
        businessModelLabel: intent.businessModelLabel,
        mode: 'laser_domain_purity',
        expansionMode: syns && syns.length > 1 ? 'expanded' : 'direct',
        label: niche.label,
        categoryFamily: niche.categoryFamily,
        countryCode: code,
        strictFilterRe: niche.strictFilterRe || null,
        rejectRe: niche.rejectRe || null,
        subvectors: syns
      };
    }
  }

  // 4. Check Pan-India & Global Commodity Trade Entities (Turmeric, Chilli, Cotton, Rice, Steel, etc.)
  const commodity = resolveCommodity(lower);
  if (commodity) {
    return {
      key: `commodity_${commodity.key}`,
      isGeneric: false,
      isParticular: true,
      intentType: 'b2b',
      businessModelLabel: 'Commodity Mandi & Mill Processing Unit',
      isProductQuery: false,
      mode: 'laser_domain_purity',
      label: commodity.label,
      categoryFamily: 'agro_commodity',
      countryCode: code,
      strictFilterRe: commodity.strictFilterRe || new RegExp(`(?:${commodity.key})`, 'i'),
      rejectRe: commodity.rejectRe || /\b(book\s*store|computer|laptop|mobile|shoe|clothing|hospital|clinic|doctor|dentist|salon)\b/i,
      subvectors: commodity.subvectors
    };
  }

  // 5. Check Universal Taxonomy Brain for Colloquials & Synonyms
  // Only expand generic umbrellas when query is purely generic (e.g. 'manufacturers'), NOT specific qualifiers ('corrugated box manufacturers', 'Apollo Pharmacy')
  const brainHit = resolveQuerySync(clean, code);
  if (brainHit && brainHit.subvectors && brainHit.subvectors.length > 0) {
    const canonicalUmbrella = resolveUmbrella(brainHit.key, code);
    const isUmbrella = Boolean(canonicalUmbrella) || UMBRELLA_REGISTRY.some((u) => u.key === brainHit.key);
    const wordCount = lower.split(/\s+/).filter(Boolean).length;
    const isBrandLike = /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*$/.test(clean) && wordCount >= 2;
    const hasSpecificQualifier = wordCount >= 2 && isUmbrella && !/^(?:best|top|all|local|near|nearby)\b/i.test(lower);
    if (!hasSpecificQualifier && !isBrandLike) {
      const derived = buildCustomDomainFilters(lower);
      return {
        ...brainHit,
        subvectors: canonicalUmbrella?.subvectors?.length ? canonicalUmbrella.subvectors : brainHit.subvectors,
        strictFilterRe: canonicalUmbrella?.strictFilterRe || brainHit.strictFilterRe || derived.customFilter,
        rejectRe: canonicalUmbrella?.rejectRe || brainHit.rejectRe || derived.sectorRejectRe || /\b(shopping\s*mall|general\s*store|kirana)\b/i,
        isGeneric: isUmbrella,
        isParticular: !isUmbrella,
        mode: isUmbrella ? 'umbrella' : 'laser_domain_purity',
        intentType: (brainHit.isLearned && (intent.intentType === 'b2b' || intent.intentType === 'store'))
          ? intent.intentType
          : (brainHit.intentType || resolveIntentForUmbrellaKey(brainHit.key)),
        businessModelLabel: intent.businessModelLabel || (brainHit.intentType === 'store' ? 'Retail Store' : 'Service Provider')
      };
    }
  }

  // Multi-word & compound niche fallback: reuse unified domain-stem & sector-reject builder
  const { stems, customFilter, sectorRejectRe, isChemicalPaintQuery } = buildCustomDomainFilters(lower);

  // 6. Clean Direct Pass-Through for specialized/uncataloged queries (e.g. "business schools", "culinary schools", "driving schools"):
  // Keep exact spell-corrected phrasing untouched without appending "Enterprises" or collapsing into K-12 umbrellas.
  const directSubvectors = isChemicalPaintQuery
    ? [clean, 'Paint Stores & Dealers', 'Waterproofing Chemical Suppliers', 'Construction Chemical Dealers']
    : [clean];
  const cleanSubvectors = Array.from(new Set(directSubvectors.filter(Boolean))).slice(0, 5);

  return {
    key: `custom_${stems.slice(0, 3).join('_')}`,
    isGeneric: false,
    isParticular: true,
    intentType: intent.intentType,
    businessModelLabel: intent.businessModelLabel,
    isProductQuery: intent.isProductQuery,
    mode: isChemicalPaintQuery ? 'direct_niche' : 'direct_passthrough',
    expansionMode: 'direct',
    label: clean,
    categoryFamily: isChemicalPaintQuery ? 'construction_chemicals' : intent.intentType === 'store' ? 'retail_store' : 'custom',
    countryCode: code,
    strictFilterRe: customFilter,
    rejectRe: sectorRejectRe,
    subvectors: cleanSubvectors
  };
}

module.exports = { PARTICULAR_NICHE_REGISTRY, classifyQuery, passesUniversalPurityGate };
