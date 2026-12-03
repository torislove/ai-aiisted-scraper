'use strict';

/**
 * server/src/services/queryNormalizer.js
 * Backend Authoritative Search & Geo Intent Normalizer.
 * Applies Damerau-Levenshtein typo correction, merged-preposition splitting,
 * and 11-country city aliasing so API scrapes & autocomplete receive clean targets.
 */

const { KNOWN_CITIES } = require('../geo');

const WORD_TYPOS = {
  hosptial: 'hospitals', hosptials: 'hospitals', hospitl: 'hospitals', hospitls: 'hospitals',
  hsopital: 'hospitals', hospiotal: 'hospitals', hospiotals: 'hospitals', hispitals: 'hospitals',
  hostpitals: 'hospitals', hosptls: 'hospitals', hospitol: 'hospitals',
  clink: 'clinics', clinc: 'clinics', clincs: 'clinics', clinik: 'clinics',
  ental: 'dental', entist: 'dentists', entists: 'dentists', dntist: 'dentists', dntists: 'dentists',
  dentl: 'dental', dantal: 'dental', denatl: 'dental', denist: 'dentists', dentits: 'dentists', dentst: 'dentists',
  octor: 'doctors', octer: 'doctors', docter: 'doctors', docotr: 'doctors', doctrs: 'doctors',
  implnts: 'implants', 'dental implnts': 'dental implants',
  optican: 'opticians', opthalmologist: 'ophthalmologists', opthalmology: 'ophthalmology',
  cardiologst: 'cardiologist', gynecolgist: 'gynecologist', orthopediccs: 'orthopedic',
  pharmcy: 'pharmacies', pharmacys: 'pharmacies', farmacy: 'pharmacies', chemst: 'chemists',
  diagnstic: 'diagnostics', diagnstics: 'diagnostics', patholgy: 'pathology',
  plumer: 'plumbers', plumers: 'plumbers', plummber: 'plumbers', plummbers: 'plumbers', plmber: 'plumbers',
  electrcian: 'electricians', eletrician: 'electricians', electrcians: 'electricians', elctrician: 'electricians',
  contrator: 'contractors', contractrs: 'contractors',
  resturant: 'restaurants', resturants: 'restaurants', restaraunt: 'restaurants', restraunts: 'restaurants', restarant: 'restaurants',
  hotls: 'hotels', htel: 'hotels', hotl: 'hotels', resrt: 'resorts', trvel: 'travel', travle: 'travel', automtive: 'automotive', mechnic: 'mechanics',
  slon: 'salons', lawer: 'lawyers', lwayer: 'lawyers', lawyrs: 'lawyers', attorny: 'attorneys', attornies: 'attorneys',
  scool: 'schools', shools: 'schools', schols: 'schools', scools: 'schools', shcool: 'schools',
  busines: 'business', bussiness: 'business', buisness: 'business', businss: 'business',
  acadamy: 'academy', academey: 'academy', consultng: 'consulting', culnary: 'culinary', drivng: 'driving', aviaton: 'aviation', robotcs: 'robotics',
  photogrphers: 'photographers', photogrpahers: 'photographers', photgraphers: 'photographers', photografers: 'photographers',
  colege: 'colleges', collegs: 'colleges', colloge: 'colleges', colloges: 'colleges', coleges: 'colleges', collages: 'colleges', collage: 'colleges', colleg: 'colleges',
  intermidiate: 'intermediate', intermedate: 'intermediate', intemediate: 'intermediate', intermediat: 'intermediate', intermadiate: 'intermediate',
  degre: 'degree', deree: 'degree', dgree: 'degree', degri: 'degree',
  polytecnic: 'polytechnic', polytechinc: 'polytechnic', politechnic: 'polytechnic', polytecnik: 'polytechnic',
  engeneering: 'engineering', enginering: 'engineering', enigneering: 'engineering', engneering: 'engineering',
  orthopidic: 'orthopedic', orthopadic: 'orthopedic', ortho: 'orthopedic',
  pediatrc: 'pediatric', paediatric: 'pediatric', pedatric: 'pediatric', paediatrics: 'pediatric',
  dermatologst: 'dermatologist', dermotologist: 'dermatologist', dermatology: 'dermatology',
  videogrpher: 'videographers', cinematogrpher: 'cinematographers', cinematographer: 'cinematographers',
  univercity: 'universities', univercities: 'universities', univeristy: 'universities', universites: 'universities',
  realtorss: 'realtors', reltors: 'realtors', proprty: 'property',
  acountants: 'accountants', manufacuring: 'manufacturing', manufcturing: 'manufacturing',
  wholesle: 'wholesale', logstics: 'logistics', warehousng: 'warehousing',
  fitnes: 'fitness', photogrpher: 'photographers', photogrpaher: 'photographers',
  veterinry: 'veterinary', veternary: 'veterinary', vetinary: 'veterinary',
  softwre: 'software companies', jewellry: 'jewellery', jwellery: 'jewellery', furinture: 'furniture',
  turmaric: 'turmeric', termaric: 'turmeric', tumeric: 'turmeric', turmairc: 'turmeric', paspu: 'pasupu', mirchi: 'chilli',
  chemcal: 'chemical', chemcals: 'chemicals', waterproffing: 'waterproofing', waterprofing: 'waterproofing',
  oaint: 'paint', oaints: 'paints', pamt: 'paint', paintr: 'painters', paintrs: 'painters', painitng: 'painting',
  florst: 'florists', florsit: 'florists', cafs: 'cafes', cafrs: 'cafes', baks: 'banks', insurnce: 'insurance',
  ayurvda: 'ayurveda', ayurvdic: 'ayurvedic', coachng: 'coaching', interor: 'interior', archtect: 'architects',
  // Indian colloquials
  kirana: 'kirana', kirna: 'kirana', krana: 'kirana', kiryana: 'kirana',
  'medical shop': 'pharmacies', 'medical store': 'pharmacies',
  netralayam: 'eye hospitals', netralayas: 'eye hospitals',
  'scan center': 'diagnostic centers', 'blood test': 'diagnostic labs',
  borewell: 'borewell', boring: 'borewell', borwell: 'borewell',
  plywood: 'plywood dealers', sanitaryware: 'bathroom fittings',
  'hardware shop': 'hardware stores', 'hardware store': 'hardware stores',
  'paint shop': 'paint dealers', fertilizer: 'fertilizer dealers',
  'tmt steel': 'steel dealers', 'cold storage': 'cold storage',
  'pg hostel': 'pg accommodation', 'paying guest': 'pg accommodation',
  coaching: 'coaching centers', tuition: 'tuition centers',
  tutorial: 'coaching centers',
  'function hall': 'banquet halls', 'marriage hall': 'banquet halls',
  mandap: 'banquet halls', shamiyana: 'tent house', shamiana: 'tent house',
  'marriage bureau': 'wedding planners', 'haldi decor': 'wedding decorators',
  'wedding decor': 'wedding decorators',
  tiffin: 'tiffin centers', 'tiffin center': 'tiffin centers',
  mess: 'mess & tiffin centers', dhaba: 'restaurants',
  'sweet shop': 'sweet shops', mithai: 'sweet shops',
  'rice mill': 'rice mills', 'dal mill': 'flour mills', 'oil mill': 'oil mills',
  chekku: 'oil mills', 'flour mill': 'flour mills',
  // Specific educational discipline phrases
  'inter college': 'intermediate colleges', 'inter colleges': 'intermediate colleges',
  'intermediate college': 'intermediate colleges', 'junior college': 'junior colleges',
  'degree college': 'degree colleges', 'engineering college': 'engineering colleges',
  'medical college': 'medical colleges', 'polytechnic college': 'polytechnic colleges',
  'polytechnic institute': 'polytechnic colleges',
  // Financial, Creative & Individual professional typos
  invester: 'investors', investers: 'investors', invsetor: 'investor', invsetors: 'investors',
  inester: 'investors', inesters: 'investors', inestor: 'investor', inestors: 'investors',
  'angel inester': 'angel investors', 'angel inesters': 'angel investors', 'angel inestor': 'angel investors',
  'angle inester': 'angel investors', 'angle inestor': 'angel investors', 'angle investor': 'angel investors', 'angle investers': 'angel investors',
  phtogrpher: 'photographers', phtographer: 'photographers', phtographers: 'photographers', phtography: 'photography',
  phtostudio: 'photo studio', 'wedding phtography': 'wedding photography',
  dentsts: 'dentists',
  'dental doctor': 'dental doctors', 'dental docter': 'dental doctors'
};

const CITY_ALIASES = {
  teanli: 'Tenali', tenali: 'Tenali',
  chilakaluripet: 'Chilakaluripet', chilakaluripeta: 'Chilakaluripet', chilakluripet: 'Chilakaluripet',
  chilakluriper: 'Chilakaluripet', chilaklutipet: 'Chilakaluripet', chilakaluipet: 'Chilakaluripet', chlkpet: 'Chilakaluripet',
  palnadu: 'Palnadu District', paalnadu: 'Palnadu District', palanadu: 'Palnadu District', palnad: 'Palnadu District', palnaud: 'Palnadu District', palnadudistrict: 'Palnadu District',
  narasaraopet: 'Narasaraopet', narsaraopet: 'Narasaraopet', narasaraopeta: 'Narasaraopet', narsaraopeta: 'Narasaraopet',
  sattenapalle: 'Sattenapalle', satenapalle: 'Sattenapalle', sattenapalli: 'Sattenapalle',
  bapatla: 'Bapatla', bapatl: 'Bapatla', baptla: 'Bapatla',
  hyderbad: 'Hyderabad', hydrabad: 'Hyderabad', hyderabd: 'Hyderabad', hyd: 'Hyderabad', secunderbad: 'Secunderabad',
  vijaywada: 'Vijayawada', vijayawad: 'Vijayawada', vijaywda: 'Vijayawada',
  visakapatnam: 'Visakhapatnam', vishakapatnam: 'Visakhapatnam', vizag: 'Visakhapatnam',
  banglore: 'Bengaluru', bangaluru: 'Bengaluru', bangalore: 'Bengaluru',
  mumbay: 'Mumbai', bombay: 'Mumbai', mumabi: 'Mumbai', delh: 'Delhi', dlhi: 'Delhi',
  guntor: 'Guntur', gntur: 'Guntur', guntr: 'Guntur', tirupathi: 'Tirupati',
  chenai: 'Chennai', madras: 'Chennai', kolkatta: 'Kolkata', calcutta: 'Kolkata',
  gurgaon: 'Gurugram', ahmadabad: 'Ahmedabad', poona: 'Pune', cochin: 'Kochi',
  andhra: 'Andhra Pradesh', andhrapradesh: 'Andhra Pradesh', telngana: 'Telangana', maharastra: 'Maharashtra',
  texa: 'Texas', txas: 'Texas', texs: 'Texas', texsa: 'Texas', texas: 'Texas', tx: 'Texas',
  calfornia: 'California', califonia: 'California', florda: 'Florida', florid: 'Florida',
  newmexico: 'New Mexico', newjersey: 'New Jersey', northcarolina: 'North Carolina',
  dals: 'Dallas', dalls: 'Dallas', dallsas: 'Dallas', dalas: 'Dallas', houstn: 'Houston', austn: 'Austin', chicgo: 'Chicago',
  sanantonio: 'San Antonio', forthworth: 'Fort Worth', miamii: 'Miami', phx: 'Phoenix',
  newyrok: 'New York', nyc: 'New York', losangeles: 'Los Angeles', sanfrancisco: 'San Francisco',
  londn: 'London', lndn: 'London', londo: 'London', manchesterr: 'Manchester', manchestr: 'Manchester', birmingam: 'Birmingham', engalnd: 'England', edinburg: 'Edinburgh',
  sydeny: 'Sydney', sydny: 'Sydney', melborn: 'Melbourne', melborne: 'Melbourne', brisban: 'Brisbane', brisbne: 'Brisbane', quensland: 'Queensland', tornto: 'Toronto', vancuver: 'Vancouver',
  singapoor: 'Singapore', dubay: 'Dubai', dubi: 'Dubai', abudabi: 'Abu Dhabi', abudhabi: 'Abu Dhabi', sharja: 'Sharjah',
  businessbay: 'Business Bay', dubaimarina: 'Dubai Marina', deira: 'Deira', jlt: 'JLT', munic: 'Munich', francfurt: 'Frankfurt'
};

const CANONICAL_CATEGORIES = [
  'hospitals', 'clinics', 'doctors', 'dental', 'dentists', 'dental doctors', 'dental implants', 'dental clinic', 'dental clinics', 'orthopedic', 'eye hospital',
  'maternity', 'pediatric', 'cardiology', 'oncology', 'neurology', 'ent', 'gastroenterology', 'urology',
  'schools', 'colleges', 'universities', 'intermediate', 'degree', 'junior colleges', 'intermediate colleges', 'degree colleges', 'engineering colleges', 'medical colleges', 'polytechnic', 'contractors', 'builders', 'plumbers', 'electricians', 'roofing',
  'lawyers', 'attorneys', 'solicitors', 'advocates', 'restaurants', 'hotels', 'automotive', 'salons', 'real estate', 'realtors', 'accountants',
  'manufacturing', 'wholesale', 'pharmacies', 'chemists', 'diagnostics', 'pathology',
  'retail', 'supermarkets', 'electronics', 'jewellery', 'furniture', 'clothing',
  'software', 'digital marketing', 'logistics', 'packers and movers', 'warehousing',
  'fitness', 'gyms', 'yoga', 'events', 'wedding planners', 'photographers', 'catering',
  'veterinary', 'pet clinics', 'physiotherapy', 'pest control', 'interior design', 'architects', 'solar',
  'tooling', 'tools', 'machining', 'equipment', 'fabrication', 'welding', 'cnc', 'mining', 'semiconductor',
  // Investment, Venture Capital & Financial categories (Prioritized over hardware)
  'investors', 'investor', 'angel investors', 'angel investor', 'venture capital', 'private equity', 'seed funds', 'seed capital', 'family offices', 'wealth management', 'startup investors',
  'inverter', 'chemicals', 'waterproofing', 'paint', 'paints', 'paint store', 'paint stores', 'painters', 'turmeric', 'spices', 'mills',
  'florist', 'florists', 'cafe', 'cafes', 'bank', 'banks', 'insurance', 'ayurveda', 'ayurvedic', 'coaching', 'dj', 'architect',
  'hospital', 'clinic', 'doctor', 'dentist', 'school', 'college', 'pharmacy', 'chemist', 'supermarket', 'grocery', 'hardware', 'salon', 'gym', 'restaurant', 'hotel', 'lawyer', 'accountant', 'plumber', 'electrician',
  // Individual medical & healthcare specialists
  'doctor', 'dentist', 'physicians', 'pediatricians', 'gynecologists', 'cardiologists', 'dermatologists', 'orthopedics', 'neurologists', 'surgeons',
  // Creative, legal & accounting specialists
  'photographer', 'videographers', 'cinematographers', 'lawyer', 'attorney', 'advocate', 'cpa', 'chartered accountants', 'architect',
  // Indian colloquials - canonical forms
  'tent house', 'banquet halls', 'function halls', 'kalyana mandapam', 'photography', 'photo studios',
  'kirana', 'grocery stores', 'tiffin centers', 'sweet shops', 'rice mills', 'flour mills', 'oil mills',
  'cold storage', 'borewell contractors', 'hardware stores', 'fertilizer dealers', 'steel dealers',
  'coaching centers', 'tuition centers', 'pg accommodation', 'wedding decorators',
  // UK & AU & AE colloquials
  'chemist', 'estate agents', 'solicitors', 'plumbers merchant', 'panel beaters', 'smash repairs', 'tradies', 'typing centers', 'pro services', 'rent a car'
];

const KNOWN_CITY_NAMES = Array.from(
  new Set([
    ...Object.values(KNOWN_CITIES || {}).map((c) => c.city).filter(Boolean),
    ...Object.values(CITY_ALIASES),
    'Texas', 'California', 'Florida', 'Illinois', 'Georgia', 'Andhra Pradesh', 'Telangana', 'Maharashtra', 'Karnataka', 'Tamil Nadu',
    'England', 'Scotland', 'New South Wales', 'Victoria', 'Queensland',
    'Dallas', 'Houston', 'Austin', 'San Antonio', 'Fort Worth', 'New York', 'Chicago', 'Miami', 'Los Angeles', 'Atlanta', 'Seattle',
    'London', 'Manchester', 'Birmingham', 'Leeds', 'Edinburgh', 'Glasgow', 'Bristol',
    'Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide', 'Canberra',
    'Toronto', 'Vancouver', 'Montreal', 'Calgary', 'Ottawa',
    'Berlin', 'Munich', 'Hamburg', 'Frankfurt', 'Cologne',
    'Paris', 'Lyon', 'Marseille', 'Toulouse', 'Nice',
    'Dubai', 'Abu Dhabi', 'Sharjah', 'Singapore', 'Auckland', 'Wellington', 'Christchurch',
    'Dublin', 'Cork', 'Galway', 'Limerick',
    'Chilakaluripet', 'Palnadu', 'Palnadu District', 'Narasaraopet', 'Sattenapalle', 'Bapatla', 'Macherla', 'Vinukonda', 'Piduguralla', 'Tenali', 'Guntur', 'Guntur District', 'NTR District', 'Bapatla District', 'Rajahmundry', 'Kakinada', 'Eluru', 'Ongole', 'Nellore', 'Kurnool', 'Anantapur', 'Kadapa',
    'Kukatpally', 'Banjara Hills', 'Jubilee Hills', 'Hitec City', 'Madhapur', 'Gachibowli', 'Ameerpet', 'Dilsukhnagar', 'Kondapur', 'Miyapur', 'Begumpet', 'LB Nagar', 'KPHB', 'Manikonda',
    'Plano', 'Frisco', 'Irving', 'Arlington', 'Garland', 'Camden', 'Westminster', 'Greenwich', 'Kensington', 'Bondi', 'Parramatta', 'Manly', 'Deira', 'Business Bay', 'Jumeirah', 'Bur Dubai', 'Dubai Marina'
  ])
);

function damerauLevenshtein(a, b) {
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

const PROTECTED_MODIFIERS = new Set([
  'rental', 'rentals', 'hire', 'near', 'best', 'house', 'centre', 'center',
  'room', 'rooms', 'home', 'shop', 'shops', 'store', 'stores', 'service',
  'services', 'contractor', 'contractors', 'dealer', 'dealers', 'trader',
  'traders', 'agent', 'agents', 'maker', 'makers', 'repair', 'repairs',
  'hostel', 'hostels', 'painter', 'painters', 'painting', 'tent', 'tents',
  'cleaner', 'cleaners', 'cleaning', 'dairy', 'dairies', 'flower', 'florist',
  'bike', 'bikes', 'book', 'books', 'pet', 'pets', 'cake', 'cakes', 'bakery',
  'firm', 'firms', 'panel', 'beaters', 'typing', 'laundry', 'optic', 'optical',
  'mobile', 'mobiles', 'phone', 'phones', 'salon', 'salons', 'chemical',
  'stationery', 'jewellery', 'jewelry', 'electrical', 'electricals', 'clothing',
  'wholesale', 'wholesaler', 'wholesalers', 'distributor', 'distributors',
  'manufacturer', 'manufacturers', 'supplier', 'suppliers', 'merchant', 'merchants',
  'exporter', 'exporters', 'importer', 'importers', 'broker', 'brokers', 'commission', 'agencies',
  // Financial, Corporate & Individual Professional Protected Tokens (NEVER coerce into hardware)
  'investor', 'investors', 'capital', 'equity', 'venture', 'fund', 'funds', 'angel', 'angels',
  'syndicate', 'syndicates', 'doctor', 'doctors', 'dentist', 'dentists', 'surgeon', 'surgeons',
  'physician', 'physicians', 'pediatrician', 'pediatricians', 'photographer', 'photographers',
  'photography', 'advocate', 'advocates', 'lawyer', 'lawyers', 'attorney', 'attorneys', 'cpa', 'architect',
  'space', 'spaces', 'working', 'coworking', 'hospital', 'hospitals', 'clinic', 'clinics', 'school', 'schools', 'college', 'colleges', 'orthodontist', 'orthodontists', 'speciality', 'specialty', 'multispeciality',
  'mall', 'malls', 'hall', 'halls', 'stall', 'stalls', 'mill', 'mills', 'car', 'cars', 'auto', 'autos', 'tire', 'tires', 'tyre', 'tyres', 'tile', 'tiles', 'pipe', 'pipes', 'wire', 'wires', 'coat', 'paint', 'paints', 'roof', 'gate', 'gates', 'lock', 'locks', 'tool', 'tools', 'hotel', 'hotels', 'spice', 'spices', 'food', 'foods', 'shoe', 'shoes', 'part', 'parts', 'gear', 'gears', 'lamp', 'lamps', 'pump', 'pumps', 'fan', 'fans', 'tax', 'taxes', 'law', 'laws', 'bar', 'bars', 'inn', 'inns',
  'business', 'driving', 'culinary', 'aviation', 'robotics', 'acting', 'music', 'dance', 'swimming', 'martial', 'coding', 'language', 'labs', 'academy', 'academies', 'cloud', 'kitchen', 'kitchens',
  'event', 'planner', 'planners', 'medical', 'supply', 'supplies', 'equipment',
  'wedding', 'weddings', 'bridal', 'tiffin', 'xerox', 'maids', 'chiller', 'physio', 'tradie', 'tradies', 'sparkie', 'sparkies', 'chippy', 'chippie', 'chippies', 'conveyancer', 'conveyancers', 'chemist', 'chemists', 'glazier', 'glaziers', 'locksmith', 'locksmiths', 'roofer', 'roofers', 'towing', 'bail', 'bonds', 'dumpster', 'skip', 'strata', 'ndis', 'amer', 'tasheel', 'golden', 'visa', 'baqala', 'freezone', 'abaya', 'oud', 'souk', 'yacht', 'lube', 'oil', 'change', 'fitter', 'fitters', 'sweep', 'sweeps', 'drilling', 'borewell', 'arborist', 'lopping', 'podiatrist', 'chiropodist', 'caravan', 'scaffolding', 'airbnb', 'care', 'gold', 'loan', 'loans'
]);

function fuzzyMatchWord(token, candidates) {
  const clean = token.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length < 4 || PROTECTED_MODIFIERS.has(clean)) return null;
  if (/^in[ve]st/i.test(clean)) {
    return clean.endsWith('s') ? 'investors' : 'investor';
  }
  if (candidates.some((c) => c.toLowerCase() === clean)) return null;
  const maxDist = clean.length >= 7 ? 2 : 1;
  let best = null;
  let bestScore = Infinity;
  for (const cand of candidates) {
    if (cand.includes(' ') || Math.abs(cand.length - clean.length) > maxDist) continue;
    const candLow = cand.toLowerCase();
    const sameFirst = clean[0] === candLow[0] ? 0 : 1;
    const d = damerauLevenshtein(clean, candLow);
    if (d > maxDist) continue;
    // Allow 1-edit first-letter typos (e.g. oaint->paint, baks->banks, florsit) when word >= 4 chars
    if (sameFirst !== 0 && (d > 1 || Math.abs(clean.length - candLow.length) > 0)) continue;
    let prefixLen = 0;
    while (prefixLen < clean.length && prefixLen < candLow.length && clean[prefixLen] === candLow[prefixLen]) prefixLen++;
    const effectiveMax = clean.length >= 7 && (prefixLen >= 2 || d <= 2 && sameFirst === 0) ? 2 : 1;
    if (d <= effectiveMax) {
      const suffixMatch = clean.slice(-2) === candLow.slice(-2) ? 1 : 0;
      const score = d * 10 + sameFirst * 4 - prefixLen - suffixMatch;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }
  }
  return best;
}

function normalizeCategory(raw = '') {
  const clean = String(raw || '').trim();
  if (!clean) return { value: '', changed: false };
  const low = clean.toLowerCase();
  if (WORD_TYPOS[low]) return { value: WORD_TYPOS[low], changed: WORD_TYPOS[low] !== low };
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 1 && (low === 'implant' || low === 'implants')) {
    return { value: 'dental implants', changed: true };
  }
  let changed = false;
  const out = words.map((w) => {
    const k = w.toLowerCase().replace(/[^a-z]/g, '');
    const fixed = WORD_TYPOS[k];
    if (fixed && !(words.length > 1 && fixed.includes(' '))) { changed = true; return fixed; }
    const f = fuzzyMatchWord(k, CANONICAL_CATEGORIES);
    if (f) { changed = true; return f; }
    return w;
  });
  const candidate = out.join(' ');
  const candidateLow = candidate.toLowerCase();
  if (WORD_TYPOS[candidateLow]) {
    return { value: WORD_TYPOS[candidateLow], changed: true };
  }
  return { value: candidate, changed: changed || candidateLow !== low };
}

function normalizeLocation(raw = '') {
  const clean = String(raw || '').trim();
  if (!clean) return { value: '', changed: false };
  const firstSegment = clean.split(',')[0].trim();
  const rest = clean.includes(',') ? ',' + clean.split(',').slice(1).join(',') : '';
  const compacted = firstSegment.toLowerCase().replace(/\s+/g, '');
  if (CITY_ALIASES[compacted]) {
    const fixed = CITY_ALIASES[compacted] + rest;
    return { value: fixed, changed: CITY_ALIASES[compacted].toLowerCase() !== firstSegment.toLowerCase() };
  }
  const exact = KNOWN_CITY_NAMES.find((c) => c.toLowerCase() === firstSegment.toLowerCase());
  if (exact) return { value: exact + rest, changed: false };
  const fuzzy = fuzzyMatchWord(firstSegment, KNOWN_CITY_NAMES);
  if (fuzzy) return { value: fuzzy + rest, changed: true };
  return { value: clean, changed: false };
}

function normalizeScrapeIntent(input, locFallback = '', ccFallback = 'IN') {
  let qRaw = '';
  let locRaw = '';
  let country = 'IN';

  if (typeof input === 'string') {
    qRaw = String(input || '').trim();
    locRaw = String(locFallback || '').trim();
    country = String(ccFallback || 'IN').toUpperCase();
  } else if (input && typeof input === 'object') {
    qRaw = String(input.query || input.q || '').trim();
    locRaw = String(input.location || input.city || input.c || locFallback || '').trim();
    country = String(input.country || ccFallback || 'IN').toUpperCase();
  }

  // Strip natural-language prefixes & trailing intent/directive tokens
  const directives = {};
  qRaw = qRaw
    .replace(/^(?:can\s+you\s+(?:please\s+)?(?:find|get|search|show)|could\s+you\s+find|please\s+(?:find|get)|find\s+me|search\s+for|look\s+for|show\s+me)\s+/i, '')
    .replace(/^(?:the|all|top(?:\s+\d+)?|best)\s+/i, '');
  if (/\b(?:phones?:\s*(?:yes|true|only)|has:phones?)\b/i.test(qRaw)) {
    directives.phonesOnly = true;
    qRaw = qRaw.replace(/\b(?:phones?:\s*(?:yes|true|only)|has:phones?)\b/gi, ' ');
  }
  if (/\b(?:(?:site|web|website):\s*(?:yes|true|only)|has:(?:site|website|web))\b/i.test(qRaw)) {
    directives.websiteOnly = true;
    qRaw = qRaw.replace(/\b(?:(?:site|web|website):\s*(?:yes|true|only)|has:(?:site|website|web))\b/gi, ' ');
  }
  const targetM = qRaw.match(/\b(?:target|min|max|goal):(\d+)\b/i);
  if (targetM) { directives.target = Number(targetM[1]); qRaw = qRaw.replace(/\b(?:target|min|max|goal):\d+\b/gi, ' '); }
  qRaw = qRaw.replace(/\b(?:open\s+now|24\s*hours?|24\s*\/\s*7|near\s+me|with\s+phone\s*(?:number|no)?)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (locRaw) locRaw = locRaw.replace(/\b(?:open\s+now|24\s*hours?|24\s*\/\s*7|near\s+me)\b/gi, ' ').replace(/\s+/g, ' ').trim();

  // 1. Extract and strip Sovereign Country suffix (all 11 countries)
  const fullLocString = `${qRaw} ${locRaw}`.trim();
  const isCanadianCityHint = /\b(?:toronto|vancouver|montreal|calgary|ottawa|edmonton|winnipeg|mississauga|brampton|hamilton|quebec|ontario|alberta|british\s+columbia)\b/i.test(fullLocString);
  const delimCC = fullLocString.match(/(?:,\s*|\s*[·•|–—]\s*|\s+-\s+|\(\s*)(IN|US|GB|AU|AE|CA|DE|FR|IE|NZ|SG|UK|UAE)\b/i);
  const endCC = fullLocString.match(/[\s,]+(IN|US|GB|AU|AE|CA|DE|FR|IE|NZ|SG|UK|UAE)$/i);
  const ccMatch = delimCC || endCC;
  if (ccMatch) {
    let code = ccMatch[1].toUpperCase();
    if (code === 'UK') code = 'GB';
    if (code === 'UAE') code = 'AE';
    const caMeansCanada = code === 'CA' && (country === 'CA' || isCanadianCityHint || /\bcanada\b/i.test(fullLocString));
    const applyCode = code !== 'CA' || caMeansCanada;
    if (applyCode) {
      country = code;
      qRaw = qRaw.replace(new RegExp(`(?:,\\s*|\\s*[·•|–—]\\s*|\\s+-\\s+|\\(\\s*)${ccMatch[1]}\\b`, 'ig'), ' ')
        .replace(new RegExp(`[\\s,]+${ccMatch[1]}$`, 'ig'), ' ').trim();
      if (locRaw) {
        locRaw = locRaw.replace(new RegExp(`(?:,\\s*|\\s*[·•|–—]\\s*|\\s+-\\s+|\\(\\s*)${ccMatch[1]}\\b`, 'ig'), ' ')
          .replace(new RegExp(`[\\s,]+${ccMatch[1]}$`, 'ig'), ' ').trim();
      }
    }
  }

  // 2. State codes for US and AU (only match UPPERCASE state codes OR comma/trailing state codes, never bare lowercase category words like 'pa system' or 'co working')
  const stateProbe = locRaw || qRaw;
  const usCompoundState = /\b(New\s+Mexico|New\s+Jersey|North\s+Carolina|South\s+Carolina|New\s+York|New\s+Hampshire|Rhode\s+Island|West\s+Virginia|North\s+Dakota|South\s+Dakota|Texas|California|Florida|Michigan|Ohio|Alabama|Missouri|Illinois|Pennsylvania|Tennessee|Indiana|Massachusetts|Virginia|Georgia|Washington|Arizona|Colorado|Oregon|Wisconsin|Minnesota|Nevada|Utah|Maryland|Kentucky|Kansas|Louisiana|Oklahoma|Iowa|Arkansas|Mississippi|Connecticut|Nebraska|Idaho|Hawaii|Maine|Montana|Delaware|Vermont|Wyoming|Alaska)\b/i.test(stateProbe);
  const usStateMatch =
    stateProbe.match(/(?:,\s*|\s+)(TX|CA|FL|NY|IL|GA|WA|AZ|CO|NC|OH|MI|PA|NJ|VA|MA|AL|MO|TN|OR|WI|MN|NV|UT|MD|KY|KS|LA)\b/) ||
    stateProbe.match(/,\s*(tx|ca|fl|ny|il|ga|wa|az|co|nc|oh|mi|pa|nj|va|ma|al|mo|tn|or|wi|mn|nv|ut|md|ky|ks|la)$/i) ||
    (locRaw ? locRaw.match(/\s+(tx|ca|fl|ny|il|ga|wa|az|co|nc|oh|mi|pa|nj|va|ma|al|mo|tn|or|wi|mn|nv|ut|md|ky|ks|la)$/i) : null);
  const rawLocationBeforeStateStrip = locRaw;
  // Disambiguate "TN": in India "Chennai, TN" / "Coimbatore, TN" means Tamil Nadu (not US Tennessee)
  const isIndianTamilNaduTn = usStateMatch
    && String(usStateMatch[1] || '').toUpperCase() === 'TN'
    && country === 'IN'
    && !/\b(?:nashville|memphis|knoxville|chattanooga|clarksville|murfreesboro|franklin|tennessee)\b/i.test(stateProbe);
  const isCaProvinceNotState = usStateMatch
    && String(usStateMatch[1] || '').toUpperCase() === 'CA'
    && (country === 'CA' || isCanadianCityHint);
  if (isIndianTamilNaduTn) {
    if (locRaw) locRaw = locRaw.replace(/(?:,\s*|\s+)tn\b/gi, ', Tamil Nadu').replace(/^,\s*/, '').trim();
  } else if (!isCaProvinceNotState && (usStateMatch || usCompoundState) && (country === 'IN' || country === 'US')) {
    country = 'US';
    if (usStateMatch) {
      qRaw = qRaw.replace(new RegExp(`(?:,\\s*|\\s+)${usStateMatch[1]}\\b`, 'g'), ' ').trim();
      if (locRaw) locRaw = locRaw.replace(new RegExp(`(?:,\\s*|\\s+)${usStateMatch[1]}\\b`, 'ig'), ' ').trim();
    }
  }
  const auStateMatch =
    stateProbe.match(/(?:,\s*|\s+)(NSW|VIC|QLD|ACT|TAS)\b/i) ||
    stateProbe.match(/(?:,\s*|\s+)(WA|SA)\b/);
  if (auStateMatch && (country === 'IN' || country === 'AU')) {
    country = 'AU';
    qRaw = qRaw.replace(new RegExp(`(?:^|[\\s,·•|–—-]+)${auStateMatch[1]}\\b`, 'ig'), ' ').trim();
    if (locRaw) locRaw = locRaw.replace(new RegExp(`(?:^|[\\s,·•|–—-]+)${auStateMatch[1]}\\b`, 'ig'), ' ').trim();
  }

  // 3. Strip UI noise tokens (e.g. '346 Zones', '107 Wards', '12 Mandals', etc.)
  qRaw = qRaw.replace(/\b\d+\s+(?:zones?|wards?|mandals?|localities?|districts?)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (locRaw) locRaw = locRaw.replace(/\b\d+\s+(?:zones?|wards?|mandals?|localities?|districts?)\b/gi, ' ').replace(/\s+/g, ' ').trim();

  // 4. Delimiter split if locRaw is empty: whitespace-bound hyphen (\s+-\s+) or symbol delimiters (preserves 'multi-speciality', 'co-working')
  if (!locRaw && qRaw) {
    const delimRe = /\s*(?:·|•|\||–|—)\s*|\s+-\s+/;
    if (delimRe.test(qRaw)) {
      const parts = qRaw.split(delimRe).map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        qRaw = parts[0];
        locRaw = parts.slice(1).join(' ');
      }
    }
  }

  let locCorrected = false;
  // 5. Preposition split (including safe 'on' for locations while preserving commercial 'on rent/hire/lease/sale/emi/call/gold')
  if (!locRaw && qRaw) {
    const prep = qRaw.match(/^(.*?)(?:\s+(?:in|near|at|around|à|in\s+der)\s+|\s+on\s+(?!(?:rent|hire|lease|sale|emi|installment\w*|credit|cash|demand|call|wheels|site|board|line|hold|time|gold|jewellery|jewelry|property)\b)|,\s*)(.*)$/i);
    if (prep) {
      qRaw = prep[1].trim();
      locRaw = prep[2].trim();
    } else {
      const glued = qRaw.match(/^([a-z]{4,}?)(?:in|at|near)\s+([a-z][a-z\s-]{2,})$/i);
      if (glued) {
        qRaw = glued[1].trim();
        locRaw = glued[2].trim();
      } else {
        const words = qRaw.split(/\s+/);
        for (let take = Math.min(3, words.length - 1); take >= 1; take--) {
          const tail = words.slice(-take).join(' ');
          if (/^(?:on|in|at|near|for|of|by|to|from)\s+/i.test(tail)) continue;
          const norm = normalizeLocation(tail);
          if (norm.changed || KNOWN_CITY_NAMES.some((c) => c.toLowerCase() === norm.value.toLowerCase())) {
            qRaw = words.slice(0, -take).join(' ');
            locRaw = norm.value;
            if (norm.changed) locCorrected = true;
            break;
          }
        }
      }
    }
  }

  // 6. Clean locRaw while keeping multi-word localities intact
  if (locRaw) {
    const normFull = normalizeLocation(locRaw);
    if (normFull.changed || KNOWN_CITY_NAMES.some((c) => c.toLowerCase() === normFull.value.toLowerCase())) {
      if (normFull.changed) locCorrected = true;
      locRaw = normFull.value;
    } else {
      const prep = locRaw.match(/^(?:.*?\s+)?(?:(?:in|near|at|around)\s+|on\s+(?!(?:rent|hire|lease|sale|emi|installment\w*|credit|cash|demand|call|wheels|site|board|line|hold|time|gold|jewellery|jewelry|property)\b))(.*)$/i);
      if (prep) locRaw = prep[1].trim();
    }
    locRaw = locRaw.replace(/^[,\s·•|–—-]+|[,\s·•|–—-]+$/g, '').trim();
  }

  // 7. Clean and deduplicate qRaw
  qRaw = qRaw.replace(/^[,\s·•|–—-]+|[,\s·•|–—-]+$/g, '').trim();
  const qWords = qRaw.split(/\s+/).filter(Boolean);
  if (qWords.length >= 4 && qWords.length % 2 === 0) {
    const half = qWords.length / 2;
    if (qWords.slice(0, half).join(' ').toLowerCase() === qWords.slice(half).join(' ').toLowerCase()) {
      qRaw = qWords.slice(0, half).join(' ');
    }
  }

  const normQ = normalizeCategory(qRaw);
  const normL = normalizeLocation(locRaw);

  return {
    query: normQ.value || qRaw,
    location: normL.value || locRaw,
    rawLocation: rawLocationBeforeStateStrip || locRaw,
    country: String(country || 'IN').toUpperCase(),
    directives,
    correctedQuery: normQ.changed,
    correctedLocation: locCorrected || normL.changed
  };
}

const ROLE_ONLY_TERMS_RE = /^(?:commission\s*agents?|dealers?|distributors?|merchants?|traders?|suppliers?|manufacturers?|producers?|exporters?|importers?|brokers?|agencies?|agents?|wholesalers?|contractors?|showrooms?|retailers?|stockists?|mills?|factories?|works?|consultants?|services?|centers?|centres?|shops?|stores?|(?:pressing|ginning|spinning|weaving|processing|polishing)\s*mills?)$/i;
const ROLE_SUFFIX_RE = /\b(wholesalers?|dealers?|distributors?|merchants?|traders?|suppliers?|manufacturers?|producers?|exporters?|importers?|commission\s*agents?|brokers?|agencies?|agents?|stores?|shops?|showrooms?|services?|contractors?|firms?|companies?|mills?|factories?|works?|industries?|centers?|centres?|specialists?|consultants?|providers?|ginning|pressing)\b/i;

function expandCompoundSearchPhrases(rawQuery = '') {
  const clean = String(rawQuery || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const clauses = clean.split(/\s*(?:&|\/|\band\b|,)\s*/i).map((c) => c.trim()).filter(Boolean);
  if (clauses.length <= 1) return [clean];

  // 1. Detect leading entity qualifier in the first clause (e.g. "Turmeric" in "Turmeric Wholesalers")
  let leadingQualifier = '';
  const firstClause = clauses[0];
  const roleMatch = firstClause.match(ROLE_SUFFIX_RE);
  if (roleMatch && roleMatch.index > 0) {
    leadingQualifier = firstClause.slice(0, roleMatch.index).trim();
  }

  // 2. Detect trailing head noun in the last clause (e.g. "Hospitals" in "Cardiology & Orthopedic Hospitals")
  const lastClause = clauses[clauses.length - 1];
  const headMatch = lastClause.match(/\b(hospitals?|clinics?|doctors?|surgeons?|specialists?|cent(?:er|re)s?|stores?|shops?|services?|agencies?|contractors?|lawyers?|attorneys?|firms?|companies|institutes?|academies?|colleges?|schools?|restaurants?|hotels?|salons?|pharmacies|labs?|mills?)$/i);
  const headNoun = headMatch ? headMatch[1] : '';

  const expanded = clauses.map((c, idx) => {
    let current = c;
    // If clause is a bare role and lacks entity qualifier, inherit leadingQualifier
    if (idx > 0 && leadingQualifier && ROLE_ONLY_TERMS_RE.test(current)) {
      current = `${leadingQualifier} ${current}`;
    }
    // If trailing head noun exists and clause lacks a category noun, inherit headNoun
    if (headNoun && !/\b(hospitals?|clinics?|doctors?|surgeons?|specialists?|dentists?|cent(?:er|re)s?|stores?|shops?|services?|agencies?|contractors?|lawyers?|attorneys?|firms?|companies|institutes?|colleges?|schools?|restaurants?|hotels?|salons?|pharmacies|labs?|mills?|wholesalers?|dealers?|merchants?|traders?)$/i.test(current)) {
      current = `${current} ${headNoun}`;
    }
    return current;
  });

  return Array.from(new Set([clean, ...expanded]));
}

function disambiguateEntity(raw = '') {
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

module.exports = {
  normalizeCategory,
  normalizeLocation,
  normalizeScrapeIntent,
  expandCompoundSearchPhrases,
  damerauLevenshtein,
  disambiguateEntity
};
