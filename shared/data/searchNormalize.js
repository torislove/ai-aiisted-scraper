/**
 * shared/data/searchNormalize.js
 * Deterministic Damerau-Levenshtein typo auto-corrector, merged-phrase splitter,
 * and 11-country city normalizer shared by OmniSearchBar.
 * Strictly <= 250 lines.
 */

import { COUNTRIES } from './countries.js';

export const STATIC_WORD_TYPOS = {
  hosptial: 'hospitals', hosptials: 'hospitals', hospitl: 'hospitals', hospitls: 'hospitals',
  hsopital: 'hospitals', hospiotal: 'hospitals', hospiotals: 'hospitals', hispitals: 'hospitals',
  hostpitals: 'hospitals', hosptls: 'hospitals', hospitol: 'hospitals', hospitla: 'hospitals',
  hospitlas: 'hospitals', hspital: 'hospitals', hspitals: 'hospitals',
  clink: 'clinics', clinc: 'clinics', clincs: 'clinics', clinik: 'clinics', clinicks: 'clinics', policlinic: 'polyclinics',
  ental: 'dental', entist: 'dentists', entists: 'dentists', dntist: 'dentists', dntists: 'dentists',
  dentl: 'dental', dantal: 'dental', denatl: 'dental', denist: 'dentists', dentits: 'dentists', dentst: 'dentists',
  octor: 'doctors', octer: 'doctors', docter: 'doctors', docotr: 'doctors', doctrs: 'doctors',
  implnts: 'implants', 'dental implnts': 'dental implants',
  optican: 'opticians', opthalmologist: 'ophthalmologists', opthalmology: 'ophthalmology',
  cardiologst: 'cardiologist', gynecolgist: 'gynecologist', orthopediccs: 'orthopedic',
  pediatrc: 'pediatric', pharmcy: 'pharmacies', pharmacys: 'pharmacies', farmacy: 'pharmacies', chemst: 'chemists',
  diagnstic: 'diagnostics', diagnstics: 'diagnostics', patholgy: 'pathology',
  plumer: 'plumbers', plumers: 'plumbers', plummber: 'plumbers', plummbers: 'plumbers', plmber: 'plumbers', plmbers: 'plumbers',
  electrcian: 'electricians', eletrician: 'electricians', electrcians: 'electricians', elctrician: 'electricians',
  contrator: 'contractors', contractrs: 'contractors', contractr: 'contractors', roofer: 'roofing',
  resturant: 'restaurants', resturants: 'restaurants', restaraunt: 'restaurants', restraunts: 'restaurants', restarant: 'restaurants',
  hotls: 'hotels', htel: 'hotels', hotl: 'hotels', automtive: 'automotive', mechnic: 'mechanics',
  slon: 'salons', saln: 'salons', parlour: 'beauty parlours',
  lawer: 'lawyers', lwayer: 'lawyers', lawyrs: 'lawyers', attorny: 'attorneys', attornies: 'attorneys', soliciter: 'solicitors', advocat: 'advocates',
  scool: 'schools', shools: 'schools', schols: 'schools', scools: 'schools', schol: 'schools', schoools: 'schools', shcool: 'schools',
  busines: 'business', bussiness: 'business', buisness: 'business', businss: 'business',
  acadamy: 'academy', academey: 'academy', consultng: 'consulting', culnary: 'culinary', drivng: 'driving', aviaton: 'aviation', robotcs: 'robotics',
  photogrphers: 'photographers', photogrpahers: 'photographers', photgraphers: 'photographers', photografers: 'photographers',
  colege: 'colleges', collegs: 'colleges', colloge: 'colleges', colloges: 'colleges', coleges: 'colleges', collages: 'colleges', collage: 'colleges', colleg: 'colleges',
  intermidiate: 'intermediate', intermedate: 'intermediate', intemediate: 'intermediate', intermediat: 'intermediate', intermadiate: 'intermediate',
  degre: 'degree', deree: 'degree', dgree: 'degree', degri: 'degree',
  polytecnic: 'polytechnic', polytechinc: 'polytechnic', politechnic: 'polytechnic',
  orthopidic: 'orthopedic', orthopadic: 'orthopedic', ortho: 'orthopedic',
  paediatric: 'pediatric', paediatrics: 'pediatric',
  videogrpher: 'videographers', cinematogrpher: 'cinematographers',
  univercity: 'universities', univercities: 'universities', univeristy: 'universities', universites: 'universities', unversity: 'universities',
  enginering: 'engineering', enigneering: 'engineering', engeneering: 'engineering',
  realtorss: 'realtors', reltors: 'realtors', realtor: 'realtors', proprty: 'property',
  acountants: 'accountants', acountant: 'accountants', accountnt: 'accountants',
  manufacuring: 'manufacturing', manufcturing: 'manufacturing', manufacurer: 'manufacturers',
  wholesle: 'wholesale', wholsalers: 'wholesalers', logstics: 'logistics', warehousng: 'warehousing',
  fitnes: 'fitness', photogrpher: 'photographers', photogrpaher: 'photographers',
  veterinry: 'veterinary', veternary: 'veterinary', vetinary: 'veterinary',
  softwre: 'software companies', softwere: 'software companies', jewellry: 'jewellery', jwellery: 'jewellery', furinture: 'furniture',
  turmaric: 'turmeric', termaric: 'turmeric', tumeric: 'turmeric', turmairc: 'turmeric', paspu: 'pasupu', mirchi: 'chilli',
  chemcal: 'chemical', chemcals: 'chemicals', waterproffing: 'waterproofing', waterprofing: 'waterproofing',
  oaint: 'paint', oaints: 'paints', pamt: 'paint', paintr: 'painters', florsit: 'florists', cafs: 'cafes', baks: 'banks',
  // Indian colloquials (single-word forms only — multi-word handled by CANONICAL_CATEGORIES)
  kirana: 'kirana', kirna: 'kirana', krana: 'kirana', kiryana: 'kirana',
  netralayam: 'eye hospitals', netralayas: 'eye hospitals',
  borewell: 'borewell', boring: 'borewell', borwell: 'borewell',
  plywood: 'plywood dealers', sanitaryware: 'bathroom fittings',
  fertilizer: 'fertilizer dealers',
  shamiyana: 'tent house', shamiana: 'tent house',
  tiffin: 'tiffin centers', dhaba: 'restaurants',
  mithai: 'sweet shops', chekku: 'oil mills',
  mandap: 'banquet halls',
  'inter college': 'intermediate colleges', 'inter colleges': 'intermediate colleges',
  'intermediate college': 'intermediate colleges', 'junior college': 'junior colleges',
  'degree college': 'degree colleges', 'engineering college': 'engineering colleges',
  'medical college': 'medical colleges', 'polytechnic college': 'polytechnic colleges',
  // Financial, Creative & Individual professional typos
  invester: 'investors', investers: 'investors', invsetor: 'investor', invsetors: 'investors',
  inester: 'investors', inesters: 'investors', inestor: 'investor', inestors: 'investors',
  'angel inester': 'angel investors', 'angel inesters': 'angel investors', 'angel inestor': 'angel investors',
  'angle inester': 'angel investors', 'angle inestor': 'angel investors', 'angle investor': 'angel investors', 'angle investers': 'angel investors',
  phtogrpher: 'photographers', phtographer: 'photographers', phtographers: 'photographers', phtography: 'photography',
  phtostudio: 'photo studio', 'wedding phtography': 'wedding photography',
  dentst: 'dentists', dentsts: 'dentists', docter: 'doctors', doctrs: 'doctors',
  'dental doctor': 'dental doctors', 'dental docter': 'dental doctors'
};

export const CITY_ALIASES = {
  teanli: 'Tenali', tenali: 'Tenali', chilakaluripet: 'Chilakaluripet', chilakaluripeta: 'Chilakaluripet', chilakluripet: 'Chilakaluripet', chilakluriper: 'Chilakaluripet', chilaklutipet: 'Chilakaluripet', chlkpet: 'Chilakaluripet',
  palnadu: 'Palnadu District', paalnadu: 'Palnadu District', palanadu: 'Palnadu District', palnad: 'Palnadu District', narasaraopet: 'Narasaraopet', narsaraopet: 'Narasaraopet', sattenapalle: 'Sattenapalle', bapatla: 'Bapatla', bapatl: 'Bapatla',
  hyderbad: 'Hyderabad', hydrabad: 'Hyderabad', hyderabd: 'Hyderabad', hyd: 'Hyderabad', secunderbad: 'Secunderabad',
  vijaywada: 'Vijayawada', vijayawad: 'Vijayawada', vijaywda: 'Vijayawada',
  visakapatnam: 'Visakhapatnam', vishakapatnam: 'Visakhapatnam', vizag: 'Visakhapatnam',
  banglore: 'Bengaluru', bangaluru: 'Bengaluru', bangalore: 'Bengaluru', bnglr: 'Bengaluru',
  mumbay: 'Mumbai', bombay: 'Mumbai', mumabi: 'Mumbai', delh: 'Delhi', dlhi: 'Delhi',
  guntor: 'Guntur', gntur: 'Guntur', guntr: 'Guntur', tirupathi: 'Tirupati',
  chenai: 'Chennai', madras: 'Chennai', kolkatta: 'Kolkata', calcutta: 'Kolkata',
  gurgaon: 'Gurugram', ahmadabad: 'Ahmedabad', poona: 'Pune', cochin: 'Kochi',
  andhra: 'Andhra Pradesh', andhrapradesh: 'Andhra Pradesh', telngana: 'Telangana', maharastra: 'Maharashtra',
  texa: 'Texas', txas: 'Texas', texs: 'Texas', texsa: 'Texas', texas: 'Texas', tx: 'Texas',
  calfornia: 'California', califonia: 'California', florda: 'Florida', florid: 'Florida',
  newmexico: 'New Mexico', newjersey: 'New Jersey', northcarolina: 'North Carolina',
  dals: 'Dallas', dalls: 'Dallas', dallsas: 'Dallas', dalas: 'Dallas', houstn: 'Houston', austn: 'Austin', chicgo: 'Chicago',
  newyrok: 'New York', nyc: 'New York', losangeles: 'Los Angeles', sanfrancisco: 'San Francisco',
  londn: 'London', lndn: 'London', londo: 'London', manchesterr: 'Manchester', manchestr: 'Manchester', birmingam: 'Birmingham', engalnd: 'England',
  sydeny: 'Sydney', sydny: 'Sydney', melborn: 'Melbourne', melborne: 'Melbourne', brisban: 'Brisbane', brisbne: 'Brisbane', quensland: 'Queensland',
  dubay: 'Dubai', dubi: 'Dubai', abudabi: 'Abu Dhabi', abudhabi: 'Abu Dhabi', sharja: 'Sharjah',
  businessbay: 'Business Bay', dubaimarina: 'Dubai Marina', deira: 'Deira', jlt: 'JLT'
};

const CANONICAL_CATEGORIES = [
  'hospitals', 'clinics', 'doctors', 'dental', 'dentists', 'dental implants', 'dental clinic', 'orthopedic', 'eye hospital',
  'maternity', 'pediatric', 'cardiology', 'oncology', 'neurology', 'ent', 'gastroenterology', 'urology',
  'schools', 'colleges', 'universities', 'engineering', 'intermediate', 'degree', 'junior colleges', 'intermediate colleges', 'degree colleges', 'engineering colleges', 'medical colleges', 'polytechnic', 'contractors', 'builders', 'plumbers', 'electricians', 'roofing',
  'lawyers', 'attorneys', 'solicitors', 'advocates', 'restaurants', 'hotels', 'automotive', 'salons', 'real estate', 'realtors', 'accountants',
  'manufacturing', 'manufacturers', 'wholesale', 'wholesalers', 'pharmacies', 'chemists', 'diagnostics', 'pathology',
  'retail', 'supermarkets', 'electronics', 'jewellery', 'furniture', 'clothing',
  'software', 'digital marketing', 'logistics', 'packers and movers', 'warehousing',
  'fitness', 'gyms', 'yoga', 'events', 'wedding planners', 'photographers', 'catering',
  'veterinary', 'pet clinics', 'physiotherapy', 'pest control', 'interior design', 'architects', 'solar',
  'turmeric', 'spices', 'mills', 'flour mills', 'chilli', 'paint', 'paints', 'paint store', 'paint stores', 'painters', 'waterproofing', 'chemicals', 'florists', 'cafes', 'banks', 'insurance', 'ayurveda', 'coaching', 'architects', 'hospital', 'clinic', 'doctor', 'dentist', 'school', 'college', 'pharmacy', 'chemist', 'supermarket', 'grocery', 'hardware', 'salon', 'gym', 'restaurant', 'hotel', 'lawyer', 'accountant', 'plumber', 'electrician',
  // Investment, Venture Capital & Financial categories
  'investors', 'investor', 'angel investors', 'angel investor', 'venture capital', 'private equity', 'seed funds', 'seed capital', 'family offices', 'wealth management', 'startup investors',
  // Individual medical & healthcare specialists
  'doctor', 'dentist', 'physicians', 'pediatricians', 'gynecologists', 'cardiologists', 'dermatologists', 'orthopedics', 'neurologists', 'surgeons',
  // Creative, legal & accounting specialists
  'photographer', 'videographers', 'cinematographers', 'lawyer', 'attorney', 'advocate', 'cpa', 'chartered accountants', 'architect',
  // Photography & events variants
  'photography', 'photo studios', 'photographers', 'videographers', 'cinematographers',
  'banquet halls', 'function halls', 'tent house', 'event decoration', 'wedding decorators',
  // Indian colloquials - canonical
  'kirana', 'grocery stores', 'tiffin centers', 'sweet shops', 'rice mills', 'oil mills',
  'cold storage', 'borewell contractors', 'hardware stores', 'coaching centers', 'tuition centers',
  'pg accommodation', 'steel dealers', 'fertilizer dealers',
];

export const ALL_KNOWN_CITIES = Array.from(
  new Set(
    COUNTRIES.flatMap((c) => c.cities || []).concat([
      'Tenali', 'Chilakaluripet', 'Palnadu', 'Palnadu District', 'Bapatla', 'Bapatla District', 'Narasaraopet', 'Sattenapalle', 'Macherla', 'Vinukonda', 'Piduguralla', 'Ongole', 'Machilipatnam', 'Gudivada', 'Toronto', 'Berlin', 'Paris', 'Dublin', 'Auckland', 'Singapore', 'Munich', 'Vancouver', 'Montreal', 'Calgary',
      'Texas', 'California', 'Florida', 'Illinois', 'Georgia', 'Washington', 'Arizona', 'Colorado', 'Massachusetts',
      'Andhra Pradesh', 'Telangana', 'Maharashtra', 'Karnataka', 'Tamil Nadu', 'Gujarat', 'Rajasthan', 'Kerala',
      'England', 'Scotland', 'Greater London', 'Greater Manchester', 'New South Wales', 'Victoria', 'Queensland',
      'Dallas County', 'Harris County', 'Travis County', 'Guntur District', 'NTR District', 'Hyderabad District',
      'Visakhapatnam', 'Tirupati', 'Warangal', 'Kolkata', 'Ahmedabad', 'Surat', 'Jaipur', 'Coimbatore',
      'Kochi', 'Gurugram', 'Secunderabad', 'San Francisco', 'Seattle', 'Boston', 'Phoenix', 'San Antonio', 'Fort Worth',
      'Liverpool', 'Bristol', 'Sheffield', 'Oxford', 'Cambridge', 'Brighton', 'Gold Coast', 'Canberra', 'Wellington', 'Christchurch',
      'Kukatpally', 'Banjara Hills', 'Jubilee Hills', 'Hitec City', 'Madhapur', 'Gachibowli', 'Ameerpet', 'Dilsukhnagar', 'Kondapur', 'Miyapur', 'Begumpet', 'LB Nagar', 'KPHB', 'Manikonda',
      'Plano', 'Frisco', 'Irving', 'Arlington', 'Garland', 'Camden', 'Westminster', 'Greenwich', 'Kensington', 'Bondi', 'Parramatta', 'Manly', 'Deira', 'Business Bay', 'Jumeirah', 'Bur Dubai', 'Dubai Marina'
    ])
  )
).sort((a, b) => b.length - a.length);

export function damerauLevenshtein(a, b) {
  const s1 = a.toLowerCase();
  const s2 = b.toLowerCase();
  const n = s1.length;
  const m = s2.length;
  if (!n) return m;
  if (!m) return n;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && s1[i - 1] === s2[j - 2] && s1[i - 2] === s2[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[n][m];
}

const STOP_WORDS = new Set(['in', 'at', 'near', 'around', 'for', 'and', 'the', 'all', 'top', 'best', 'find', 'show', 'me']);
const PROTECTED_MODIFIERS = new Set([
  'rental', 'rentals', 'hire', 'near', 'best', 'house', 'centre', 'center', 'room', 'rooms', 'home', 'shop', 'shops', 'store', 'stores',
  'service', 'services', 'contractor', 'contractors', 'dealer', 'dealers', 'trader', 'traders', 'agent', 'agents', 'maker', 'makers',
  'repair', 'repairs', 'hostel', 'hostels', 'painter', 'painters', 'painting', 'tent', 'tents', 'cleaner', 'cleaners', 'cleaning',
  'dairy', 'dairies', 'flower', 'florist', 'bike', 'bikes', 'book', 'books', 'pet', 'pets', 'cake', 'cakes', 'bakery', 'firm', 'firms',
  'panel', 'beaters', 'typing', 'laundry', 'optic', 'optical', 'mobile', 'mobiles', 'phone', 'phones', 'salon', 'salons', 'chemical',
  'stationery', 'jewellery', 'jewelry', 'electrical', 'electricals', 'clothing', 'wholesale', 'wholesaler', 'wholesalers', 'distributor',
  'distributors', 'manufacturer', 'manufacturers', 'supplier', 'suppliers', 'merchant', 'merchants', 'exporter', 'exporters',
  'importer', 'importers', 'broker', 'brokers', 'commission', 'agencies', 'investor', 'investors', 'capital', 'equity', 'venture',
  'fund', 'funds', 'angel', 'angels', 'syndicate', 'syndicates', 'doctor', 'doctors', 'dentist', 'dentists', 'surgeon', 'surgeons',
  'physician', 'physicians', 'pediatrician', 'pediatricians', 'photographer', 'photographers', 'photography', 'advocate', 'advocates',
  'lawyer', 'lawyers', 'attorney', 'attorneys', 'cpa', 'architect', 'space', 'spaces', 'working', 'coworking', 'hospital', 'hospitals', 'clinic', 'clinics', 'school', 'schools', 'college', 'colleges', 'mall', 'malls', 'hall', 'halls', 'stall', 'stalls', 'mill', 'mills', 'car', 'cars', 'auto', 'autos', 'tire', 'tires', 'tyre', 'tyres', 'tile', 'tiles', 'pipe', 'pipes', 'wire', 'wires', 'coat', 'paint', 'paints', 'roof', 'gate', 'gates', 'lock', 'locks', 'tool', 'tools', 'hotel', 'hotels', 'spice', 'spices', 'food', 'foods', 'shoe', 'shoes', 'part', 'parts', 'gear', 'gears', 'lamp', 'lamps', 'pump', 'pumps', 'fan', 'fans', 'tax', 'taxes', 'law', 'laws', 'bar', 'bars', 'inn', 'inns',
  'orthodontist', 'orthodontists', 'speciality', 'specialty', 'multispeciality', 'business', 'driving', 'culinary', 'aviation',
  'robotics', 'acting', 'music', 'dance', 'swimming', 'martial', 'coding', 'language', 'labs', 'academy', 'academies', 'cloud', 'kitchen', 'kitchens', 'event', 'planner', 'planners', 'medical', 'supply', 'supplies', 'equipment', 'wedding', 'weddings', 'bridal', 'tiffin', 'xerox', 'maids', 'chiller', 'physio', 'tradie', 'tradies', 'sparkie', 'sparkies', 'chippy', 'chippie', 'chippies', 'conveyancer', 'conveyancers', 'chemist', 'chemists', 'glazier', 'glaziers', 'locksmith', 'locksmiths', 'roofer', 'roofers', 'towing', 'bail', 'bonds', 'dumpster', 'skip', 'strata', 'ndis', 'amer', 'tasheel', 'golden', 'visa', 'baqala', 'freezone', 'abaya', 'oud', 'souk', 'yacht', 'lube', 'oil', 'change', 'fitter', 'fitters', 'sweep', 'sweeps', 'drilling', 'borewell', 'arborist', 'lopping', 'podiatrist', 'chiropodist', 'caravan', 'scaffolding', 'airbnb', 'care', 'gold', 'loan', 'loans'
]);

function fuzzyMatchWord(token, candidates) {
  const clean = token.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length < 4 || STOP_WORDS.has(clean) || PROTECTED_MODIFIERS.has(clean)) return null;
  if (/^in[ve]st/i.test(clean)) return clean.endsWith('s') ? 'investors' : 'investor';
  if (candidates.some((c) => c.toLowerCase() === clean)) return null;
  const maxDist = clean.length >= 7 ? 2 : 1;
  let best = null, bestScore = Infinity;
  for (const cand of candidates) {
    if (cand.includes(' ') || Math.abs(cand.length - clean.length) > maxDist) continue;
    const candLow = cand.toLowerCase();
    const sameFirst = clean[0] === candLow[0] ? 0 : 1;
    const d = damerauLevenshtein(clean, candLow);
    if (d > maxDist || (sameFirst !== 0 && (d > 1 || clean.length !== candLow.length))) continue;
    let prefixLen = 0;
    while (prefixLen < clean.length && prefixLen < candLow.length && clean[prefixLen] === candLow[prefixLen]) prefixLen++;
    const effectiveMax = clean.length >= 7 && (prefixLen >= 2 || (d <= 2 && sameFirst === 0)) ? 2 : 1;
    if (d <= effectiveMax) {
      const score = d * 10 + sameFirst * 4 - prefixLen;
      if (score < bestScore) { bestScore = score; best = cand; }
    }
  }
  return best;
}

export function autoCorrectTypedQuery(rawInput = '', { commitFinalToken = false } = {}) {
  const str = String(rawInput || '');
  if (!str.trim()) return { text: str, changed: false, replacements: [] };
  const endsWithSpace = /\s$/.test(str);
  const parts = str.split(/(\s+|,)/);
  let lastWordIdx = -1;
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i] && !/^\s+$/.test(parts[i]) && parts[i] !== ',') { lastWordIdx = i; break; }
  }
  const replacements = [];
  const next = parts.map((part, idx) => {
    if (!part || /^\s+$/.test(part) || part === ',') return part;
    if (idx === lastWordIdx && !endsWithSpace && !commitFinalToken) return part;
    const low = part.toLowerCase().replace(/[^a-z]/g, '');
    if (!low || STOP_WORDS.has(low)) return part;
    let fixed = CITY_ALIASES[low] || STATIC_WORD_TYPOS[low];
    let nextWord = '';
    for (let j = idx + 1; j < parts.length; j += 1) {
      if (parts[j] && !/^\s+$/.test(parts[j]) && parts[j] !== ',') {
        nextWord = parts[j].toLowerCase().replace(/[^a-z]/g, '');
        break;
      }
    }
    if (fixed && nextWord && fixed.toLowerCase().endsWith(` ${nextWord}`)) fixed = null;
    if (!fixed && nextWord !== 'pradesh') {
      const catFix = fuzzyMatchWord(low, CANONICAL_CATEGORIES);
      const cityFix = !catFix ? fuzzyMatchWord(low, ALL_KNOWN_CITIES) : null;
      fixed = catFix || cityFix;
    }
    if (fixed && fixed.toLowerCase() !== part.toLowerCase()) {
      replacements.push({ from: part, to: fixed });
      return fixed;
    }
    return part;
  });
  return { text: next.join(''), changed: replacements.length > 0, replacements };
}

export function normalizeCategoryText(rawCat = '') {
  const cleanStr = String(rawCat || '').trim();
  if (!cleanStr) return { value: '', changed: false };
  const wholeLower = cleanStr.toLowerCase();
  if (STATIC_WORD_TYPOS[wholeLower]) return { value: STATIC_WORD_TYPOS[wholeLower], changed: true };

  const words = cleanStr.split(/\s+/).filter(Boolean);
  if (words.length === 1 && (wholeLower === 'implant' || wholeLower === 'implants')) {
    return { value: 'dental implants', changed: true };
  }
  let changed = false;
  const fixedWords = words.map((w) => {
    const low = w.toLowerCase().replace(/[^a-z]/g, '');
    if (!low) return w;
    const mapped = STATIC_WORD_TYPOS[low];
    if (mapped && !(words.length > 1 && mapped.includes(' '))) {
      changed = true;
      return mapped;
    }
    const fuzzy = fuzzyMatchWord(low, CANONICAL_CATEGORIES);
    if (fuzzy && fuzzy !== low) {
      changed = true;
      return fuzzy;
    }
    return w;
  });
  const candidate = fixedWords.join(' ');
  const candidateLow = candidate.toLowerCase();
  if (STATIC_WORD_TYPOS[candidateLow]) {
    return { value: STATIC_WORD_TYPOS[candidateLow], changed: true };
  }
  return { value: candidate, changed: changed || candidateLow !== wholeLower };
}

export function normalizeCityName(rawCity = '') {
  const cleanStr = String(rawCity || '').trim();
  if (!cleanStr) return { value: '', changed: false };
  const lower = cleanStr.toLowerCase().replace(/\s+/g, '');
  if (CITY_ALIASES[lower]) return { value: CITY_ALIASES[lower], changed: CITY_ALIASES[lower].toLowerCase() !== cleanStr.toLowerCase() };
  const exactKnown = ALL_KNOWN_CITIES.find((c) => c.toLowerCase() === cleanStr.toLowerCase());
  if (exactKnown) return { value: exactKnown, changed: false };

  const fuzzy = fuzzyMatchWord(cleanStr, ALL_KNOWN_CITIES);
  if (fuzzy) return { value: fuzzy, changed: true };
  return { value: cleanStr, changed: false };
}

export function strictParseSearchIntent(rawInput, currentCity = '') {
  let text = String(rawInput || '').trim();
  text = text.replace(/^(?:can\s+you\s+(?:please\s+)?(?:find|get|search|show)|could\s+you\s+find|please\s+(?:find|get)|find\s+me|search\s+for|look\s+for|show\s+me)\s+/i, '');
  text = text.replace(/^(?:the|all|top(?:\s+\d+)?|best)\s+/i, '');
  // Extract power directives & trailing intent/hours modifiers without corrupting city/category
  const directives = {};
  if (/\b(?:phones?:\s*(?:yes|true|only)|has:phones?)\b/i.test(text)) {
    directives.phonesOnly = true;
    text = text.replace(/\b(?:phones?:\s*(?:yes|true|only)|has:phones?)\b/gi, ' ');
  }
  if (/\b(?:(?:site|web|website):\s*(?:yes|true|only)|has:(?:site|website|web))\b/i.test(text)) {
    directives.websiteOnly = true;
    text = text.replace(/\b(?:(?:site|web|website):\s*(?:yes|true|only)|has:(?:site|website|web))\b/gi, ' ');
  }
  const targetM = text.match(/\b(?:target|min|max|goal):(\d+)\b/i);
  if (targetM) { directives.target = Number(targetM[1]); text = text.replace(/\b(?:target|min|max|goal):\d+\b/gi, ' '); }
  text = text.replace(/\b(?:open\s+now|24\s*hours?|24\s*\/\s*7|near\s+me|with\s+phone\s*(?:number|no)?)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return { q: '', c: '', rawQ: '', rawC: '', didCorrect: false, directives };

  // 1. Strip sovereign country suffix if present (all 11 countries)
  const delimCC = text.match(/(?:,\s*|\s*[·•|–—]\s*|\s+-\s+|\(\s*)(IN|US|GB|AU|AE|CA|DE|FR|IE|NZ|SG|UK|UAE)\b/i);
  const endCC = text.match(/[\s,]+(IN|US|GB|AU|AE|CA|DE|FR|IE|NZ|SG|UK|UAE)$/i);
  const ccMatch = delimCC || endCC;
  if (ccMatch && (ccMatch[1].toUpperCase() !== 'CA' || /\b(?:toronto|vancouver|montreal|calgary|ottawa|edmonton|canada)\b/i.test(text))) {
    text = text.replace(new RegExp(`(?:,\\s*|\\s*[·•|–—]\\s*|\\s+-\\s+|\\(\\s*)${ccMatch[1]}\\b`, 'ig'), ' ')
      .replace(new RegExp(`[\\s,]+${ccMatch[1]}$`, 'ig'), ' ').trim();
  }

  // 2. Strip UI noise tokens (e.g. '346 Zones', '107 Wards')
  text = text.replace(/\b\d+\s+(?:zones?|wards?|mandals?|localities?|districts?)\b/gi, ' ').replace(/\s+/g, ' ').trim();

  let rawQ = '';
  let rawC = '';

  // 3. Delimiter split: whitespace-bound hyphen (\s+-\s+) or symbol delimiters (never split 'multi-speciality' or 'co-working')
  const delimRe = /\s*(?:·|•|\||–|—)\s*|\s+-\s+/;
  if (delimRe.test(text)) {
    const parts = text.split(delimRe).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      rawQ = parts[0];
      rawC = parts.slice(1).join(' ');
    }
  }

  // 4. Preposition split (incl. safe 'on' excluding commercial 'on rent/hire/sale/emi/call/gold')
  if (!rawC && text) {
    const m = text.match(/^(.*?)(?:\s+(?:in|near|at|around|à|in\s+der)\s+|\s+on\s+(?!(?:rent|hire|lease|sale|emi|installment\w*|credit|cash|demand|call|wheels|site|board|line|hold|time|gold|jewellery|jewelry|property)\b)|,\s*)(.*)$/i);
    if (m) {
      rawQ = m[1].trim();
      rawC = m[2].trim();
    } else {
      const glued = text.match(/^([a-z]{4,}?)(?:in|at|near)\s+([a-z][a-z\s-]{2,})$/i);
      if (glued) {
        rawQ = glued[1].trim();
        rawC = glued[2].trim();
      } else {
        const parts = text.split(/\s+/);
        let matched = false;
        for (let take = Math.min(3, parts.length - 1); take >= 1; take--) {
          const tail = parts.slice(-take).join(' ');
          if (/^(?:on|in|at|near|for|of|by|to|from)\s+/i.test(tail)) continue;
          const norm = normalizeCityName(tail);
          if (norm.changed || ALL_KNOWN_CITIES.some((c) => c.toLowerCase() === norm.value.toLowerCase())) {
            rawQ = parts.slice(0, -take).join(' ');
            rawC = norm.value;
            matched = true;
            break;
          }
        }
        if (!matched) {
          rawQ = text;
          rawC = currentCity || '';
        }
      }
    }
  } else if (!rawQ && text) {
    rawQ = text;
  }

  // 5. Clean rawC while keeping multi-word localities intact
  if (rawC) {
    const normFull = normalizeCityName(rawC);
    if (normFull.changed || ALL_KNOWN_CITIES.some((c) => c.toLowerCase() === normFull.value.toLowerCase())) {
      rawC = normFull.value;
    } else {
      const prep = rawC.match(/^(?:.*?\s+)?(?:(?:in|near|at|around)\s+|on\s+(?!(?:rent|hire|lease|sale|emi|installment\w*|credit|cash|demand|call|wheels|site|board|line|hold|time|gold|jewellery|jewelry|property)\b))(.*)$/i);
      if (prep) rawC = prep[1].trim();
    }
    rawC = rawC.replace(/^[,\s·•|–—]+|[,\s·•|–—]+$/g, '').trim();
  }

  // 6. Clean and deduplicate rawQ
  rawQ = rawQ.replace(/^[,\s·•|–—-]+|[,\s·•|–—-]+$/g, '').trim();
  const qWords = rawQ.split(/\s+/).filter(Boolean);
  if (qWords.length >= 4 && qWords.length % 2 === 0) {
    const half = qWords.length / 2;
    if (qWords.slice(0, half).join(' ').toLowerCase() === qWords.slice(half).join(' ').toLowerCase()) {
      rawQ = qWords.slice(0, half).join(' ');
    }
  }

  const normCat = normalizeCategoryText(rawQ);
  const normCity = normalizeCityName(rawC);
  return {
    q: normCat.value,
    c: normCity.value,
    rawQ,
    rawC,
    directives,
    didCorrect: normCat.changed || normCity.changed
  };
}

const ROLE_ONLY_TERMS_RE = /^(?:commission\s*agents?|dealers?|distributors?|merchants?|traders?|suppliers?|manufacturers?|producers?|exporters?|importers?|brokers?|agencies?|agents?|wholesalers?|contractors?|showrooms?|retailers?|stockists?|mills?|factories?|works?|consultants?|services?|centers?|centres?|shops?|stores?|(?:pressing|ginning|spinning|weaving|processing|polishing)\s*mills?)$/i;
const ROLE_SUFFIX_RE = /\b(wholesalers?|dealers?|distributors?|merchants?|traders?|suppliers?|manufacturers?|producers?|exporters?|importers?|commission\s*agents?|brokers?|agencies?|agents?|stores?|shops?|showrooms?|services?|contractors?|firms?|companies?|mills?|factories?|works?|industries?|centers?|centres?|specialists?|consultants?|providers?|ginning|pressing)\b/i;

export function expandCompoundSearchPhrases(rawQuery = '') {
  const clean = String(rawQuery || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const clauses = clean.split(/\s*(?:&|\/|\band\b|,)\s*/i).map((c) => c.trim()).filter(Boolean);
  if (clauses.length <= 1) return [clean];

  let leadingQualifier = '';
  const firstClause = clauses[0];
  const roleMatch = firstClause.match(ROLE_SUFFIX_RE);
  if (roleMatch && roleMatch.index > 0) {
    leadingQualifier = firstClause.slice(0, roleMatch.index).trim();
  }

  const lastClause = clauses[clauses.length - 1];
  const headMatch = lastClause.match(/\b(hospitals?|clinics?|doctors?|surgeons?|specialists?|cent(?:er|re)s?|stores?|shops?|services?|agencies?|contractors?|lawyers?|attorneys?|firms?|companies|institutes?|academies?|colleges?|schools?|restaurants?|hotels?|salons?|pharmacies|labs?|mills?)$/i);
  const headNoun = headMatch ? headMatch[1] : '';

  const expanded = clauses.map((c, idx) => {
    let current = c;
    if (idx > 0 && leadingQualifier && ROLE_ONLY_TERMS_RE.test(current)) {
      current = `${leadingQualifier} ${current}`;
    }
    if (headNoun && !/\b(hospitals?|clinics?|doctors?|surgeons?|specialists?|dentists?|cent(?:er|re)s?|stores?|shops?|services?|agencies?|contractors?|lawyers?|attorneys?|firms?|companies|institutes?|colleges?|schools?|restaurants?|hotels?|salons?|pharmacies|labs?|mills?|wholesalers?|dealers?|merchants?|traders?)$/i.test(current)) {
      current = `${current} ${headNoun}`;
    }
    return current;
  });

  return Array.from(new Set([clean, ...expanded]));
}

export function disambiguateEntity(raw = '') {
  const clean = String(raw || '').toLowerCase().trim();
  if (!clean) return { entityType: 'establishment', vertical: 'general', isIndividual: false, isEstablishment: true };

  const individualPatterns = [
    /\b(doctors?|dentists?|surgeons?|physicians?|pediatricians?|gynecologists?|cardiologists?|dermatologists?|orthopedics?|orthopedists?|neurologists?|oncologists?)\b/i,
    /\b(photographers?|cinematographers?|videographers?)\b/i,
    /\b(angel\s*in(?:ve|e)stors?|angel\s*in(?:ve|e)sters?|in(?:ve|e)stors?|in(?:ve|e)sters?|venture\s*partners?|seed\s*angels?|syndicate\s*leads?)\b/i,
    /\b(lawyers?|advocates?|attorneys?|solicitors?|barristers?)\b/i,
    /\b(cpa|chartered\s*accountants?|statutory\s*auditors?|tax\s*consultants?)\b/i,
    /\b(architects?|interior\s*designers?)\b/i,
    /\b(realtors?|real\s*estate\s*agents?|brokers?)\b/i
  ];

  const establishmentPatterns = [
    /\b(hospitals?|clinics?|nursing\s*homes?|diagnostic\s*centers?|labs?)\b/i,
    /\b(studios?|agencies?|companies?|firms?|houses?)\b/i,
    /\b(venture\s*capital\s*firms?|seed\s*funds?|private\s*equity\s*firms?|family\s*offices?|accelerators?)\b/i,
    /\b(schools?|colleges?|universities?|institutes?|academies?)\b/i,
    /\b(restaurants?|hotels?|cafes?|resorts?)\b/i
  ];

  const hasIndividual = individualPatterns.some(p => p.test(clean));
  const hasEstablishment = establishmentPatterns.some(p => p.test(clean));

  let vertical = 'general';
  if (/(?:doctor|dentist|cardiolog|pediatr|gynecol|dermatol|ortho|surgeon|physician|hospital|clinic)/i.test(clean)) vertical = 'medical';
  else if (/(?:photograph|cinematograph|videograph|studio)/i.test(clean)) vertical = 'creative';
  else if (/(?:in(?:ve|e)stor|in(?:ve|e)ster|venture|seed\s*fund|private\s*equity|syndicate|capital)/i.test(clean)) vertical = 'investment';
  else if (/(?:lawyer|advocate|attorney|solicitor|barrister|law firm)/i.test(clean)) vertical = 'legal';
  else if (/(?:cpa|chartered accountant|accounting firm|auditor)/i.test(clean)) vertical = 'finance';

  if (hasIndividual && !hasEstablishment) {
    return {
      entityType: 'individual',
      vertical,
      isIndividual: true,
      isEstablishment: false,
      isHybrid: false
    };
  }

  if (hasIndividual && hasEstablishment) {
    return {
      entityType: 'hybrid',
      vertical,
      isIndividual: true,
      isEstablishment: true,
      isHybrid: true
    };
  }

  return {
    entityType: 'establishment',
    vertical,
    isIndividual: false,
    isEstablishment: true,
    isHybrid: false
  };
}
