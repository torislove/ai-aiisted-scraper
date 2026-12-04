'use strict';

/**
 * server/src/taxonomy/umbrellas.js
 * Exhaustive Generic Umbrella Sub-Category Matrix across 15 Major Commercial Sectors
 * and 11 Sovereign Nations (IN, US, GB, AU, CA, DE, FR, AE, SG, NZ, IE).
 * Every sub-category in an umbrella is searched in EVERY municipal zone.
 */

const { DOCTOR_16_BY_COUNTRY } = require('./specialists');
const {
  DENTAL_SUBS_BY_COUNTRY,
  HOTEL_SUBS_BY_COUNTRY,
  TRAVEL_TOURISM_SUBS_BY_COUNTRY,
  AUTOMOTIVE_SUBS_BY_COUNTRY,
  SALON_SUBS_BY_COUNTRY,
  REAL_ESTATE_SUBS_BY_COUNTRY,
  MANUFACTURING_SUBS_BY_COUNTRY,
  WHOLESALE_SUBS_BY_COUNTRY,
  DIAGNOSTICS_SUBS_BY_COUNTRY,
  RETAIL_SUBS_BY_COUNTRY,
  IT_SOFTWARE_SUBS_BY_COUNTRY,
  LOGISTICS_SUBS_BY_COUNTRY,
  FITNESS_SUBS_BY_COUNTRY,
  EVENTS_SUBS_BY_COUNTRY,
  PHOTOGRAPHY_SUBS_BY_COUNTRY,
  CATERING_SUBS_BY_COUNTRY,
  BANQUET_SUBS_BY_COUNTRY,
  VETERINARY_SUBS_BY_COUNTRY
} = require('./umbrellaSubs');

const INTERNATIONAL_LOCALE_TAX = {
  CA: require('./international/ca'),
  DE: require('./international/de'),
  FR: require('./international/fr'),
  IE: require('./international/ie'),
  NZ: require('./international/nz'),
  SG: require('./international/sg')
};

const UMBRELLA_TO_INTL_KEY = {
  schools: ['schools'],
  colleges: ['colleges'],
  clinics: ['doctors'],
  doctors: ['doctors'],
  dental: ['dental'],
  contractors: ['contractors', 'builders', 'renovation'],
  lawyers: ['lawyers'],
  financial: ['accountants', 'corporate'],
  real_estate: ['realtor'],
  pharmacies: ['pharmacies'],
  hospitals: ['hospitals']
};

function resolveIntlUmbrellaSubs(key, code) {
  const tax = INTERNATIONAL_LOCALE_TAX[code];
  if (!tax?.sectors) return null;
  const candidateKeys = UMBRELLA_TO_INTL_KEY[key] || [key];
  for (const cats of Object.values(tax.sectors)) {
    if (!cats || typeof cats !== 'object' || Array.isArray(cats)) continue;
    for (const ck of candidateKeys) {
      if (Array.isArray(cats[ck]) && cats[ck].length > 0) return cats[ck];
    }
  }
  return null;
}

const HOSPITAL_SUBS_BY_COUNTRY = {
  IN: [
    'Multi-Speciality Hospitals', 'Super Speciality Hospitals', 'General Hospitals & Nursing Homes',
    'Dental Clinics & Dental Hospitals', 'Eye Hospitals & Eye Clinics', 'Orthopedic Hospitals & Bone Joint Clinics',
    'Maternity, Gynecology & IVF Centers', 'Children & Pediatric Hospitals & Clinics', 'Cardiac & Heart Care Hospitals',
    'Cancer & Oncology Care Centers', 'Neurology, Brain & Spine Hospitals', 'ENT, Head & Neck Hospitals & Clinics',
    'Gastroenterology & Liver Hospitals', 'Kidney, Urology & Dialysis Centers', 'Diagnostic Centers & Pathology Labs',
    'Skin & Dermatology Clinics', 'Trauma & Emergency Care Hospitals'
  ],
  US: [
    'Regional Medical Centers', 'Acute Care & General Hospitals', 'Multi-Specialty Health Systems',
    'Dental & Oral Surgery Clinics', 'Orthopedic & Spine Centers', 'Ophthalmic & Eye Institutes',
    'Women & Maternity Hospitals', 'Children\'s Hospitals & Clinics', 'Heart & Vascular Institutes',
    'Cancer Treatment Centers', 'Neurology & Stroke Centers', 'ENT & Head-Neck Centers',
    'Digestive & Liver Centers', 'Urology & Kidney Centers', 'Diagnostic & Imaging Centers',
    'Dermatology & Skin Clinics', 'Level I Trauma & Emergency Hospitals'
  ],
  GB: [
    'Multi-Speciality Private Hospital', 'NHS Trust & Acute Hospital', 'General Hospital & Infirmary',
    'Dental Practices & Dental Hospitals', 'Orthopaedic & Spine Hospital', 'Ophthalmic & Eye Clinics',
    'Maternity & Women Hospital', 'Children & Paediatric Hospital', 'Cardiac & Heart Hospital',
    'Cancer & Oncology Centre', 'Neurology & Neurosurgery Hospital', 'ENT & Audiology Clinics',
    'Gastroenterology Hospital', 'Urology & Renal Hospital', 'Diagnostic & Medical Imaging Centres',
    'Dermatology & Skin Clinics', 'Trauma & Urgent Care Hospital'
  ],
  AU: [
    'Public & Private Hospitals', 'Regional Base Hospitals', 'Day Surgery & Specialist Hospitals',
    'Dental Surgeries & Dental Hospitals', 'Orthopaedic & Joint Replacement Hospitals', 'Eye & Ophthalmic Hospitals & Clinics',
    'Maternity & Women\'s Hospitals', 'Children\'s & Paediatric Hospitals', 'Cardiac & Heart Hospitals',
    'Oncology & Cancer Centres', 'Neurology & Spine Hospitals', 'ENT Hospitals & Clinics',
    'Gastroenterology Hospitals', 'Urology & Renal Hospitals', 'Diagnostic Pathology & Imaging Centres',
    'Dermatology Clinics', 'Emergency & Trauma Hospitals'
  ],
  AE: [
    'Multi-Specialty Hospitals', 'JCI Accredited Medical Centers', 'Private & Government Hospitals',
    'Dental Clinics & Surgical Centers', 'Orthopedic & Spine Centers', 'Eye & Ophthalmology Hospitals & Clinics',
    'Maternity & IVF Hospitals', 'Pediatric Hospitals & Clinics', 'Cardiac & Heart Centers',
    'Oncology & Cancer Hospitals', 'Neurology & Neurosurgery Centers', 'ENT & Sinus Hospitals',
    'Gastroenterology Hospitals', 'Urology & Kidney Centers', 'Diagnostic Labs & Scan Centers',
    'Dermatology & Laser Clinics', '24/7 Emergency & Trauma Hospitals'
  ],
  default: [
    'Multi-Speciality Hospitals', 'Super Speciality Medical Centers', 'General Hospitals & Clinics',
    'Dental Clinics & Hospitals', 'Orthopedic & Spine Hospitals', 'Eye & Ophthalmic Hospitals & Clinics',
    'Maternity, Women & Fertility Hospitals', 'Children & Pediatric Hospitals', 'Cardiac & Heart Hospitals',
    'Cancer & Oncology Hospitals', 'Neurology & Neurosurgery Hospitals', 'ENT, Head & Neck Hospitals',
    'Gastroenterology Hospitals', 'Kidney, Urology & Dialysis Centers', 'Diagnostic Centers & Labs',
    'Skin & Dermatology Clinics', 'Trauma & Emergency Hospitals'
  ]
};

const UMBRELLA_REGISTRY = [
  {
    key: 'hospitals',
    label: 'Hospitals (All Specialties)',
    matchRe: /^(?:hospitals?(?:\s*(?:&|and|\/)\s*nursing\s*homes?)?|general\s*hospitals?|multi[\s-]*speciali?ty\s*hospitals?|super[\s-]*speciali?ty\s*hospitals?|krankenh(?:aus|äuser)|kliniken|h[oô]pitaux|h[oô]pital|medical\s+cent(?:er|re)s?)$/i,
    strictFilterRe: /(hospital|nursing\s*home|super\s*special|multi\s*special|trauma|emergency\s*care|medical\s*cent(?:er|re)|health\s*cent(?:er|re)|medicity|clinic|polyclinic|doctor|physician|dental|dentist|eye|ophthalm|netralaya|maternity|fertility|ivf|pediatr|child|orthoped|cardio|heart|cancer|oncolog|neuro|brain|spine|ent\b|gastro|liver|kidney|urolog|dialysis|diagnost|patholog|scan\s*cent|dermatol|skin|ayurved|homeopath|physio|rehab|infirmary|sanatorium|krankenhaus|klinik|klinikum|h[oô]pital|clinique)/i,
    rejectRe: /(optician|lenskart|spectacle|eyewear|sunglass|eye\s*care\s*opticals|\bopticals\b|apollo\s*pharmacy|medplus|medical\s*store|\bchemist\b|pet\s*hospital|animal\s*hospital|veterinary|\bvet\s*clinic\b|dog\s*clinic|medical\s*equipment\s*supplier)/i,
    subcategoriesByCountry: HOSPITAL_SUBS_BY_COUNTRY
  },
  {
    key: 'clinics',
    label: 'Medical Clinics & Doctors (All 16 Specialties)',
    matchRe: /^(?:clinics?(?:\s*(?:&|and|\/)\s*doctors?)?|medical\s+clinics?|doctors?(?:\s*(?:&|and|\/)\s*clinics?)?|physicians?|polyclinics?|(?:private|bulk[\s-]*billing)\s*(?:gp|general\s*practitioners?|doctors?|clinics?)|arztprax(?:is|en)|[aä]rzte|cabinets?\s+m[eé]dicaux|m[eé]decins?)$/i,
    strictFilterRe: /(clinic|doctor|physician|polyclinic|specialist|dent|ortho|eye|ophthalm|dermat|skin|pediatr|ent\b|gynec|cardio|neuro|gastro|urolog|oncolog|diabet|endocrin|pulmon|nephrol|psychiatr|physio|diagnostic|patholog|praxis|arzt|cabinet|m[eé]decin)/i,
    rejectRe: /(pet\s*clinic|animal\s*clinic|veterinary|lenskart|\bopticals\b|optician|eyewear|sunglass|medical\s*store|\bchemist\b)/i,
    subcategoriesByCountry: DOCTOR_16_BY_COUNTRY
  },
  {
    key: 'dental',
    label: 'Dental & Oral Care (All Sub-Categories)',
    matchRe: /^(?:dental|dentists?(?:\s*(?:&|and|\/)\s*(?:dental\s*(?:hospitals?|clinics?|care)|orthodont\w*))?|dental\s*(?:hospitals?|clinics?|practices?|surger(?:y|ies)|care|(?:clinics?\s*&\s*)?orthodont\w*)|dental\s*clinics?\s*&\s*\w+|orthodont\w*|dentistry|zahn(?:arzt|ärzte|medizin|klinik)|dentistes?)$/i,
    strictFilterRe: /(dental|dentist|orthodont|endodont|teeth|tooth|dental\s*implant|periodont|prosthodont|oral\s*care|oral\s*surgery|dento|zahn|chirurgien\s*dentiste|cabinet\s*dentaire)/i,
    rejectRe: /(eye\s*clinic|eye\s*hospital|optician|lenskart|optical|netralaya|ophthalmolog|maternity|fertility|gynec|orthopedic|ortho\s*care|general\s*hospital|hair\s*implant|breast\s*implant|cochlear|veterinary)/i,
    subcategoriesByCountry: DENTAL_SUBS_BY_COUNTRY
  },
  {
    key: 'schools',
    label: 'Schools (All Sub-Categories)',
    matchRe: /^(?:schools?|education|schulen|[eé]coles?)$/i,
    strictFilterRe: /(school|academy|vidyalaya|montessori|kindergarten|preschool|high\s*school|public\s*school|convent|grammar\s*school|schule|[eé]cole|lyc[eé]e)/i,
    rejectRe: /(driving\s*school|motor\s*training|dog\s*training|pet\s*school|bookstore|uniform\s*shop|plant\s*nursery|garden\s*cent(?:er|re)|hairdresser|beauty\s*(?:parlou?r|salon|spa|studio|school|therapy|academy)|makeup\s*studio|scuba|diving\s*instructor|martial\s*arts|karate|taekwondo|kickboxing|kung\s*fu|samba\s*school|flamenco\s*school|salsa\s*school|dance\s*(?:school|studio|academy|class)|ballet\s*school|music\s*school|chess\s*academy|computer\s*(?:training|institute|school|center|centre)|software\s*training|coaching\s*cent(?:er|re)|tuition\s*cent(?:er|re)|training\s*cent(?:er|re)|playground|sports\s*ground|stadium|cricket\s*ground|religious\s*organi[sz]ation|church|mosque|temple|synagogue|swim\s*school|languages\s*school|wholesal|rice\s*wholesaler)/i,
    subcategoriesByCountry: {
      IN: ['CBSE & ICSE High Schools', 'International & IB Schools', 'State Board High Schools', 'Primary & Elementary Schools', 'Montessori & Play Schools', 'Residential & Convent Schools'],
      US: ['Public & Charter High Schools', 'Private & Preparatory Schools', 'Elementary & Middle Schools', 'STEM & Magnet Academies', 'Montessori & Preschools'],
      GB: ['Grammar & Independent Schools', 'Primary Schools & Nurseries', 'Secondary Schools & Academies', 'Sixth Form Colleges', 'Montessori Preschools'],
      AU: ['Public Primary & High Schools', 'Independent & Grammar Schools', 'Catholic Regional Colleges', 'Early Learning & Preschools'],
      AE: ['British & IB Curriculum Schools', 'American International Schools', 'CBSE & Indian High Schools', 'Nurseries & Early Learning Centers'],
      default: ['Primary & Elementary Schools', 'High & Secondary Schools', 'International & Private Schools', 'Montessori & Preschools']
    }
  },
  {
    key: 'colleges',
    label: 'Colleges & Universities (All Disciplines)',
    matchRe: /^(?:colleges?|universit(?:y|ies)|higher\s+education)$/i,
    strictFilterRe: /(college|university|universities|polytechnic|institute\s+of\s+technology|tech(?:nical)?\s+institute|engineering\s*(?:college|institute|university)|medical\s*(?:college|school|university)|business\s*school|law\s*(?:college|school)|nursing\s*(?:college|school)|community\s*college|junior\s*college|campus|sixth\s*form|tafe)/i,
    rejectRe: /(elementary|primary\s*school|middle\s*school|high\s*school|kindergarten|preschool|play\s*school|daycare|nursery|child\s*care|infant|babies|martial\s*arts|jiu-jitsu|karate|kung\s*fu|taekwondo|kickboxing|driving\s*school|motor\s*training|dog\s*training|dance\s*(?:school|studio|academy)|ballet\s*school|music\s*school|swim\s*school|gymnastics|sports\s*academy|hospital|medical\s*cent(?:er|re)|clinic|dental|dentist|pharmacy|chemist|diagnostic|women'?s\s*institute|non-profit\s*organi[sz]ation|wikipedia|britannica|libretexts|explained)/i,
    subcategoriesByCountry: {
      IN: ['Engineering & Technology Colleges', 'Medical & Nursing Colleges', 'Degree, Arts & Science Colleges', 'Management & MBA Institutes', 'Pharmacy & Polytechnic Colleges', 'Law Colleges'],
      US: ['Universities & State Colleges', 'Community & Junior Colleges', 'Medical & Nursing Schools', 'Business & MBA Schools', 'Law Schools', 'Technical & Trade Institutes'],
      GB: ['Universities & Higher Education', 'Further Education (FE) Colleges', 'Medical & Law Schools', 'Business Schools', 'Sixth Form & Technical Colleges'],
      AU: ['Universities & Campuses', 'TAFE & Vocational Institutes', 'Medical & Nursing Faculties', 'Business & Law Schools'],
      AE: ['International University Campuses', 'Higher Colleges of Technology', 'Business & Management Institutes', 'Engineering & Aviation Academies'],
      default: ['Engineering & Technology Colleges', 'Medical & Nursing Colleges', 'Degree, Arts & Science Colleges', 'Management & MBA Institutes']
    }
  },
  {
    key: 'contractors',
    label: 'Contractors & Home Trades (All Trades)',
    matchRe: /^(?:contractors?|trades|tradies|home\s+services?|builders?|mep\s*contractors?|fit[\s-]*out\s*(?:compan(?:y|ies)|contractors?))$/i,
    strictFilterRe: /(contractors?|builders?|constructions?|plumb\w*|electr\w*|hvac|heating|air\s*conditioning|roof\w*|paint\w*|carpent\w*|joiners?|masons?|floor\w*|til(?:ing|er)s?|solar|waterproof\w*|mep\b)/i,
    rejectRe: /(real\s*estate\s*agent|property\s*broker|interior\s*gift\s*shop|paint\s*store\s*only|hardware\s*store\s*only|sanitary\s*store|tile\s*store|furniture\s*(?:store|showroom)|shopping\s*mall)/i,
    subcategoriesByCountry: {
      IN: ['Building Construction Contractors', 'Plumbing Contractors', 'Electrical Contractors', 'AC & HVAC Repair Contractors', 'Waterproofing & Roofing Contractors', 'Painting & Interior Contractors', 'Carpentry & Modular Kitchen', 'Solar EPC Installers'],
      US: ['General Building Contractors', 'Plumbers & Rooter Contractors', 'Licensed Electricians', 'HVAC & Heating Contractors', 'Roofing & Siding Contractors', 'Painting & Remodeling Contractors', 'Solar Panel Installers'],
      GB: ['Building & Extension Contractors', 'Gas Safe Plumbers & Heating', 'NICEIC Electricians', 'Roofing & Loft Conversion', 'Carpenters & Joiners', 'Painters & Decorators'],
      AU: ['Master Builders & Tradies', 'Licensed Plumbers & Gasfitters', 'Master Electricians', 'Air Conditioning & HVAC Tradies', 'Roofing & Concreting Contractors', 'CEC Solar Installers'],
      AE: ['MEP & Fit-Out Contractors', 'Civil & Villa Construction', 'AC & Chiller Maintenance', 'DEWA Electrical & Plumbing Contractors', 'Interior Fit-Out & Renovation'],
      default: ['General Building Contractors', 'Plumbers & Heating Engineers', 'Licensed Electricians', 'HVAC & Air Conditioning Contractors', 'Roofing & Waterproofing Contractors', 'Solar EPC & Installers']
    }
  },
  {
    key: 'lawyers',
    label: 'Lawyers & Law Firms (All Practice Areas)',
    matchRe: /^(?:lawyers?|attorneys?|solicitors?|advocates?|law\s+firms?)$/i,
    strictFilterRe: /(lawyers?|attorneys?|solicitors?|barristers?|advocates?|law\s*firms?|legal|chambers?|avocats?|rechtsanw[aä]lte?)/i,
    rejectRe: /(stamp\s*vendor|photocopy|xerox\s*shop|legal\s*stationery|printing\s*press|copy\s*shop|sub\s*registrar)/i,
    subcategoriesByCountry: {
      IN: ['High Court & Civil Advocates', 'Corporate & Commercial Lawyers', 'Property & RERA Lawyers', 'Family & Matrimonial Advocates', 'Criminal Defense Advocates', 'Tax & GST Advocates'],
      US: ['Personal Injury Attorneys', 'Corporate & Business Law Firms', 'Family Law & Divorce Attorneys', 'Criminal Defense & DUI Lawyers', 'Real Estate & Estate Planning Attorneys', 'Immigration Lawyers'],
      GB: ['Solicitors & Law Practices', 'Conveyancing & Property Solicitors', 'Family & Divorce Solicitors', 'Corporate & Commercial Law Firms', 'Personal Injury & Employment Solicitors'],
      AU: ['Solicitors & Legal Practices', 'Conveyancing & Property Lawyers', 'Family & Estate Lawyers', 'Commercial & Corporate Law Firms', 'Criminal & Migration Lawyers'],
      AE: ['Advocates & Legal Consultants', 'DIFC & ADGM Corporate Law Firms', 'Real Estate & RERA Legal Advisors', 'Arbitration & Commercial Lawyers'],
      default: ['Civil & Litigation Law Firms', 'Corporate & Commercial Lawyers', 'Real Estate & Property Lawyers', 'Family & Divorce Lawyers', 'Criminal Defense Advocates']
    }
  },
  {
    key: 'restaurants',
    label: 'Restaurants & Dining (All Cuisines)',
    matchRe: /^(?:restaurants?|dining|food\s+and\s+dining|eateries)$/i,
    strictFilterRe: /(restaurant|dining|bistro|brasserie|cafe|coffee|biryani|grill|barbecue|steakhouse|pizzeria|thali|tiffin|dhaba|kitchen|eatery|gastropub)/i,
    rejectRe: /(kitchen\s*equipment|utensil\s*wholesaler|grocery\s*supermarket|fertilizer|commercial\s*catering\s*equipment|restaurant\s*supply\s*store)/i,
    subcategoriesByCountry: {
      IN: ['Family Multi-Cuisine Restaurants', 'Biryani & Tandoor Restaurants', 'Pure Vegetarian & Thali Restaurants', 'South Indian Tiffin & Dining', 'Fine Dining & Rooftop Restaurants', 'Cafes & Coffee Houses'],
      US: ['Steakhouses & American Grills', 'Italian Trattorias & Pizzerias', 'Mexican & Tex-Mex Restaurants', 'Family & Casual Dining', 'Cafes & Breakfast Diners', 'Seafood & Sushi Restaurants'],
      GB: ['British Gastropubs & Inns', 'Indian Curry Houses & Tandoori', 'Fish & Chip Shops', 'Italian Restaurants & Pizzerias', 'Artisan Cafes & Tea Rooms'],
      AU: ['Modern Australian Bistros', 'Specialty Coffee & Brunch Cafes', 'Craft Breweries & Pub Dining', 'Asian Fusion & Thai Restaurants', 'Italian Pizzerias'],
      AE: ['Arabic & Levantine Fine Dining', 'Multi-Cuisine & Luxury Hotel Dining', 'Indian & Pakistani Restaurants', 'Specialty Cafes & Shawarma Grills', 'Seafood & Waterfront Restaurants'],
      default: ['Family & Casual Dining Restaurants', 'Fine Dining & Bistros', 'Steakhouse & Grill', 'Cafes & Coffee Houses', 'Seafood Restaurants']
    }
  },
  {
    key: 'hotels',
    label: 'Hotels & Hospitality (All Tiers)',
    matchRe: /^(?:hotels?|hospitality|accommodations?|lodging|homestays?|resorts?)$/i,
    strictFilterRe: /(hotel|resort|inn|suites|lodge|serviced\s*apartment|boutique\s*stay|motel|residency|homestay|guest\s*house|aparthotel|bed\s*(?:and|&)\s*breakfast|\bb&b\b)/i,
    rejectRe: /(student\s*hostel\s*mess|(?:boys|girls|mens|womens|student)\s*hostel|\bpg\b|railway\s*ticket\s*agent|hostel\s*mess|pg\s*mess|bus\s*stand|real\s*estate\s*agent)/i,
    subcategoriesByCountry: HOTEL_SUBS_BY_COUNTRY
  },
  {
    key: 'travel_tourism',
    label: 'Travel Agencies, Tour Operators & Tourist Transport',
    matchRe: /^(?:travel(?:ling|ing)?|travels?|travel\s*agenc(?:y|ies)|travel\s*agents?|tour\s*operators?|tours?\s*(?:and|&)\s*travels?|holiday\s*planners?|tourism)$/i,
    strictFilterRe: /(travel|tour|tours|tourism|holiday|vacation|safari|excursion|ticketing|visa\s*consult|cab|taxi|coach|charter|shuttle|transfer|dmc|honeymoon|pilgrimage|itinerar)/i,
    rejectRe: /(courier|parcel|cargo|packers?\s*(?:and|&)?\s*movers|freight|hospital|clinic|pharmacy|hardware|supermarket|driving\s*school)/i,
    subcategoriesByCountry: TRAVEL_TOURISM_SUBS_BY_COUNTRY
  },
  {
    key: 'automotive',
    label: 'Automotive Sales & Service (All Sub-Categories)',
    matchRe: /^(?:automotive|auto\s*(?:services?|repairs?|mechanics?)|car\s*(?:services?|repairs?|garages?|mechanics?)|mechanics?|garages?|mot\s*garages?)$/i,
    strictFilterRe: /(auto|cars?|motors?|vehicles?|mechanics?|garages?|tyres?|tires?|wheel\s*alignment|body\s*shops?|collision|smash\s*repairs?|detailings?|car\s*showrooms?|auto\s*showrooms?|car\s*dealerships?|\bmot\b)/i,
    rejectRe: /(driving\s*school|bicycle\s*(?:toy\s*)?shop|toy\s*cars|cycle\s*store|bicycle\s*repair\s*only|jewell?ery|furniture|supermarket|grocery|beauty\s*salon)/i,
    subcategoriesByCountry: AUTOMOTIVE_SUBS_BY_COUNTRY
  },
  {
    key: 'salons',
    label: 'Salons, Beauty & Aesthetics (All Sub-Categories)',
    matchRe: /^(?:salons?|beauty|beauty\s*(?:salons?|parlou?rs?)|hair\s*(?:salons?|dressers?)|barbers?(?:\s*shops?)?|spas?)$/i,
    strictFilterRe: /(salons?|parlou?rs?|barbers?|hair|beauty|makeup|bridal|spas?|nail|lash|aesthetics?|cosmetolog\w*)/i,
    rejectRe: /(hardware|automobile|pet\s*grooming|veterinary|medical\s*clinic|beauty\s*supply|salon\s*equipment|cosmetic\s*(?:store|shop|wholesale))/i,
    subcategoriesByCountry: SALON_SUBS_BY_COUNTRY
  },
  {
    key: 'real_estate',
    label: 'Real Estate & Property (All Sub-Categories)',
    matchRe: /^(?:real\s+estate|realtors?|property|estate\s+agents?|immobilien)$/i,
    strictFilterRe: /(real\s*estate|realtors?|property|estate\s*agents?|developers?|builders?|housing|commercial\s*leasing|immobilien|agence\s*immobili[eè]re)/i,
    rejectRe: /(cement\s*retail|paint\s*shop|hardware\s*store|building\s*materials?\s*store|shopping\s*mall)/i,
    subcategoriesByCountry: REAL_ESTATE_SUBS_BY_COUNTRY
  },
  {
    key: 'financial',
    label: 'Accountants & Financial Services (All Sub-Categories)',
    matchRe: /^(?:accountants?|accounting|auditors?|auditing|chartered\s*accountants?|ca\s*firms?|cpa\s*firms?|financial\s+services?|tax\s*(?:consultants?|advisors?)|steuerberater)$/i,
    strictFilterRe: /\b(accountants?|chartered\s*accountants?|\bca\b|\bcpa\b|auditors?|audits?|tax(?:ation)?|bookkeep\w*|wealth|financial\s*advisors?|insurance|mortgage|steuerberater|expert[\s-]comptable)\b/i,
    rejectRe: /(atm\s*machine|\batm\b|pawn\s*shop|cash\s*point\s*only|money\s*transfer\s*kiosk|shopping\s*mall|general\s*store)/i,
    subcategoriesByCountry: {
      IN: ['Chartered Accountants (CA)', 'GST & Income Tax Consultants', 'Audit & Bookkeeping Firms', 'Wealth & Mutual Fund Advisors', 'Business Loan & Insurance Agencies'],
      US: ['Certified Public Accountants (CPA)', 'IRS Tax & Bookkeeping Firms', 'Audit & Assurance Practices', 'Wealth Management Advisors', 'Commercial Insurance Brokers'],
      GB: ['Chartered Accountants (ACCA / ICAEW)', 'HMRC Tax & VAT Advisors', 'Bookkeeping & Payroll Firms', 'FCA Financial Advisors', 'Commercial Insurance Brokers'],
      AU: ['CPA Australia & Chartered Accountants', 'ATO Tax & BAS Agents', 'Bookkeeping & SMSF Advisors', 'Mortgage & Business Finance Brokers'],
      AE: ['Corporate Audit & VAT Consultants', 'UAE Corporate Tax Advisors', 'PRO & Business Setup Accountants', 'Commercial Insurance & Wealth Advisors'],
      default: ['Chartered Accountants & CPA Firms', 'Tax, GST & VAT Consultants', 'Audit & Bookkeeping Services', 'Wealth & Investment Advisors']
    }
  },
  {
    key: 'manufacturing',
    label: 'Manufacturing & Industrial Units (All Sub-Categories)',
    matchRe: /^(?:manufacturing|manufacturers?|factor(?:y|ies)|industrial|industries)$/i,
    strictFilterRe: /(manufactur\w*|factor(?:y|ies)|industrial|machining|\bcnc\b|fabricat\w*|plastic|packaging|processing|engineering\s*works|mills?|chemical|pharma|elektronik|maschinenbau)/i,
    rejectRe: /(beauty\s*salon|grocery\s*retail|retail\s*store\s*only|residential\s*society|shopping\s*mall|supermarket)/i,
    subcategoriesByCountry: MANUFACTURING_SUBS_BY_COUNTRY
  },
  {
    key: 'wholesale',
    label: 'Wholesalers & Distributors (All Sub-Categories)',
    matchRe: /^(?:wholesalers?|wholesale|distributors?|stockists?|traders?)$/i,
    strictFilterRe: /(wholesal\w*|distributors?|stockists?|traders?|commission\s*agents?|mandis?|cash\s*and\s*carry|wholesale\s*suppliers?|exporters?|importers?|trade\s*counters?)/i,
    rejectRe: /(salon|beauty\s*parlour|retail\s*store\s*only|hospital|clinic|department\s*store|supermarket)/i,
    subcategoriesByCountry: WHOLESALE_SUBS_BY_COUNTRY
  },
  {
    key: 'pharmacies',
    label: 'Pharmacies, Chemists & Medical Stores',
    matchRe: /^(?:pharmac(?:y|ies)|(?:discount|community|late[\s-]*night|24\/7)?\s*chemists?|medical\s+stores?|drugstores?|apothek(?:e|en))$/i,
    strictFilterRe: /(pharmac|chemist|medical\s*store|drugstore|apotheke|apollo\s*pharmacy|medplus|wellness\s*forever|generic\s*medicine)/i,
    rejectRe: /(veterinary|animal\s*clinic|pet\s*clinic|beauty\s*salon)/i,
    subcategoriesByCountry: {
      IN: ['Retail Medical Stores & Chemists', '24/7 Apollo / MedPlus Pharmacies', 'Surgical & Medical Supply Stores', 'Ayurvedic & Homeopathy Pharmacies'],
      US: ['Retail Pharmacies & Drugstores', '24/7 Drive-Thru Pharmacies', 'Compounding & Specialty Pharmacies', 'Surgical & Mobility Supply Stores'],
      GB: ['NHS & Community Chemists', 'Late-Night Pharmacies', 'Mobility & Medical Equipment Shops', 'Private Travel Clinics & Pharmacies'],
      AU: ['Discount & Community Chemists', '24/7 Late-Night Pharmacies', 'Compounding Pharmacies', 'Medical & Mobility Supply Stores'],
      AE: ['24/7 Licensed Pharmacies', 'Hospital & Clinic Pharmacies', 'Surgical & Medical Equipment Stores'],
      default: ['Retail Pharmacies & Chemists', '24/7 Medical & Drug Stores', 'Surgical & Medical Supply Stores']
    }
  },
  {
    key: 'diagnostics',
    label: 'Diagnostic Labs & Pathology Centers',
    matchRe: /^(?:diagnostics?|diagnostic\s*(?:cent(?:er|re)s?|labs?)|pathology(?:\s*labs?)?|labs?|radiology|mri|ct\s*scan|scan\s*cent(?:er|re)s?)$/i,
    strictFilterRe: /(diagnostics?|patholog\w*|labs?|laborator\w*|radiolog\w*|imaging|mri|ct\s*scan|ultrasound|blood\s*bank|scan\s*cent(?:er|re)s?)/i,
    rejectRe: /(veterinary|animal|computer\s*lab|photo\s*lab|blood\s*donation\s*camp\s*only|dental\s*lab|dental|dentist|orthodont|implant|eye\s*hospital|optical)/i,
    subcategoriesByCountry: DIAGNOSTICS_SUBS_BY_COUNTRY
  },
  {
    key: 'retail',
    label: 'Retail, Showrooms & Commercial Stores',
    matchRe: /^(?:retail|retail\s*stores?|stores?|shops?|showrooms?|retailers?)$/i,
    strictFilterRe: /(store|shop|showroom|supermarket|hypermarket|mart|boutique|jewel|furniture|electronics|appliance|apparel|footwear|optical|bookstore)/i,
    rejectRe: /(wholesale\s*only|hospital|clinic|lawyer|plumber)/i,
    subcategoriesByCountry: RETAIL_SUBS_BY_COUNTRY
  },
  {
    key: 'it_software',
    label: 'IT, Software & Digital Agencies',
    matchRe: /^(?:it\s*software|it\s*compan(?:y|ies)|software\s*compan(?:y|ies)|software|information\s*technology|it\s*services?|digital\s*marketing|web\s*design|tech\s*companies)$/i,
    strictFilterRe: /(software|it\s*service|technology|digital\s*marketing|seo|web\s*design|app\s*dev|saas|cloud|cybersecurity|systems|infotech|solutions)/i,
    rejectRe: /(mobile\s*repair|computer\s*spare\s*shop|cafe|cyber\s*cafe|xerox)/i,
    subcategoriesByCountry: IT_SOFTWARE_SUBS_BY_COUNTRY
  },
  {
    key: 'logistics',
    label: 'Logistics, Transport & Packers',
    matchRe: /^(?:logistics?|transport|packers?\s*(?:and|&)?\s*movers?|freight|cargo|warehousing|couriers?)$/i,
    strictFilterRe: /(logistics|transport|packer|mover|freight|cargo|shipping|warehouse|cold\s*storage|courier|supply\s*chain|fleet)/i,
    rejectRe: /(travel\s*agent|driving\s*school|bus\s*stop|auto\s*stand)/i,
    subcategoriesByCountry: LOGISTICS_SUBS_BY_COUNTRY
  },
  {
    key: 'fitness',
    label: 'Fitness, Gyms & Sports Clubs',
    matchRe: /^(?:gyms?|fitness|fitness\s*cent(?:er|re)s?|yoga|pilates|crossfit|sports\s*club)$/i,
    strictFilterRe: /(gym|fitness|yoga|pilates|crossfit|zumba|health\s*club|workout|martial\s*arts|sports\s*academy|swimming)/i,
    rejectRe: /(sports\s*equipment\s*shop|supplement\s*retail\s*only|physiotherapy|hospital)/i,
    subcategoriesByCountry: FITNESS_SUBS_BY_COUNTRY
  },
  {
    key: 'events',
    label: 'Events, Weddings & Event Planners',
    matchRe: /^(?:events?|event\s*management|weddings?|wedding\s*planners?|events?\s*planners?|corporate\s*events?)$/i,
    strictFilterRe: /(event|wedding\s*planner|decorator|florist|mandap|tent\s*house|shamiana|sound\s*system|stage\s*lighting|corporate\s*event)/i,
    rejectRe: /(photo\s*xerox|passport\s*photo\s*booth|stationery\s*shop|photographer|photo\s*studio)/i,
    subcategoriesByCountry: EVENTS_SUBS_BY_COUNTRY
  },
  {
    key: 'photography',
    label: 'Photographers, Studios & Videography',
    matchRe: /^(?:photograph(?:y|ers?)|photo\s*studios?|wedding\s*photograph(?:y|ers?)|candid\s*photograph(?:y|ers?)|videograph(?:y|ers?)|studios?)$/i,
    strictFilterRe: /(photograph|photo\s*studio|videograph|cinematograph|candid|portrait|wedding\s*shoot|camera\s*rent|framing)/i,
    rejectRe: /(photo\s*xerox|passport\s*photo\s*booth|stationery\s*shop|event\s*hall|banquet|mandap|caterer|catering|hospital|clinic|diagnostic|pathology|dental|dentist|eye\s*care|nursing\s*home|polyclinic|maternity|pharmacy|chemist)/i,
    subcategoriesByCountry: PHOTOGRAPHY_SUBS_BY_COUNTRY
  },
  {
    key: 'catering',
    label: 'Catering Services & Food Caterers',
    matchRe: /^(?:cater(?:ing|ers?)|food\s*catering)$/i,
    strictFilterRe: /(cater|caterer|catering|biryani\s*cater|buffet\s*service|live\s*counter|wedding\s*food)/i,
    rejectRe: /(event\s*hall|banquet|tent\s*house|mandap|photographer)/i,
    subcategoriesByCountry: CATERING_SUBS_BY_COUNTRY
  },
  {
    key: 'banquet_halls',
    label: 'Banquet Halls, Mandapams & Venues',
    matchRe: /^(?:banquet\s*halls?|function\s*halls?|marriage\s*halls?|wedding\s*venues?|reception\s*halls?|kalyana\s*mandapams?|kalyana\s*mandap|convention\s*cent(?:er|re)s?|community\s*halls?|sabha\s*halls?)$/i,
    strictFilterRe: /(banquet|function\s*hall|marriage\s*hall|kalyana\s*mandapam|convention|reception\s*hall|ballroom|party\s*hall|wedding\s*venue)/i,
    rejectRe: /(caterer\s*only|photographer|tent\s*house\s*only|sound\s*system\s*only|hostel)/i,
    subcategoriesByCountry: BANQUET_SUBS_BY_COUNTRY
  },
  {
    key: 'tent_house',
    label: 'Tent House, Stage & Event Decoration',
    matchRe: /^(?:(?:(?:wedding|marriage|function|party)\s*)?tent\s*wal(?:a|e|ah)s?|tent\s*houses?|tent\s*rentals?|marquee\s*hire|party\s*(?:tent\s*)?rentals?|shamiyanas?|shamianas?|pandals?|stage\s*decorations?|mandap\s*decorations?|wedding\s*decorations?|event\s*decorations?|led\s*light\s*rentals?|chair\s*(?:&|and)?\s*table\s*rentals?)$/i,
    strictFilterRe: /(tents?|marquees?|shamiyanas?|shamianas?|stage\s*decor\w*|mandap\s*decor\w*|led\s*light\s*rental|chair\s*(?:&|and)?\s*table\s*rental|party\s*rental|event\s*rental|generator\s*rental|sound\s*system)/i,
    rejectRe: /(banquet\s*hall|hotel|hostel|hospital|clinic)/i,
    subcategoriesByCountry: {
      IN: ['Tent House & Shamiyana Rentals', 'Mandap & Stage Decoration Contractors', 'Wedding Floral & Light Decoration', 'Plastic Chair, Table & Furniture Rentals', 'Generator & LED Light Rentals'],
      US: ['Party Tent & Canopy Rentals', 'Wedding & Event Stage Decorators', 'Chair, Table & Linen Rentals', 'Outdoor Lighting & Generator Hire'],
      GB: ['Marquee & Stretch Tent Hire', 'Wedding & Event Stage Decor', 'Table, Chair & Event Equipment Hire'],
      AU: ['Marquee & Party Hire', 'Event Staging & Lighting Hire', 'Chair, Table & Linen Rentals'],
      AE: ['Luxury Event Tent & Majlis Rentals', 'Wedding Stage & Lighting Decor', 'Furniture, Chandelier & Seating Rentals'],
      default: ['Tent & Marquee Hire', 'Stage & Event Decoration', 'Chair & Table Rentals']
    }
  },
  {
    key: 'kirana',
    label: 'Kirana, Grocery & Provision Stores',
    matchRe: /^(?:kiran(?:a|as)(?:\s*(?:stores?|shops?))?|kirna|krana|kiryana(?:\s*(?:stores?|shops?))?|provision\s*stores?|general\s*stores?|grocery\s*stores?|milk\s*bars?|dair(?:y|ies)(?:\s*(?:stores?|shops?|parlou?rs?))?|corner\s*shops?|baqala|mama\s*shops?)$/i,
    strictFilterRe: /(kirana|provision|grocery|general\s*store|supermarket|departmental|kiryana|milk\s*bar|dairy|corner\s*shop|convenience|baqala|minimart|sp[aä]ti|[eé]picerie)/i,
    rejectRe: /(hospital|clinic|pharmacy|restaurant|hotel|computer|electrical)/i,
    subcategoriesByCountry: {
      IN: ['Kirana & Provision Stores', 'General & Departmental Stores', 'Wholesale Grocery & Ration Dealers'],
      GB: ['Corner Shops & General Stores', 'Off-Licence & Convenience Stores'],
      US: ['Grocery & Convenience Stores', 'Deli & Specialty Food Stores'],
      AU: ['Convenience Stores & Milk Bars', 'Local Grocers & Supermarkets'],
      NZ: ['Dairies & Convenience Stores', 'Local Supermarkets & Grocers'],
      IE: ['Local Grocers & Convenience Stores', 'Corner Shops & Supermarkets'],
      AE: ['Baqala & Grocery Stores', 'Hypermarkets & Convenience Stores'],
      DE: ['Lebensmittelgeschäfte & Spätis', 'Supermärkte & Nachbarschaftsläden'],
      FR: ['Épiceries & Supérettes', 'Commerces d\'Alimentation Générale'],
      SG: ['Provision Shops & Minimarts', 'Supermarkets & Neighbourhood Grocers'],
      default: ['Grocery & Provision Stores', 'General Stores & Supermarkets']
    }
  },
  {
    key: 'veterinary',
    label: 'Veterinary & Pet Care',
    matchRe: /^(?:veterinar(?:y|ians?)|vets?|pet\s*clinics?|pet\s*hospitals?|animal\s*hospitals?|pet\s*care)$/i,
    strictFilterRe: /(vet|veterinar|pet\s*clinic|pet\s*hospital|animal\s*hospital|animal\s*clinic|pet\s*care|pet\s*grooming|kennel)/i,
    rejectRe: /(human\s*hospital|dental\s*clinic|maternity|orthopedic|cardiology|pediatric)/i,
    subcategoriesByCountry: VETERINARY_SUBS_BY_COUNTRY
  }
];

function resolveUmbrella(query, countryCode = 'IN') {
  const clean = String(query || '').trim();
  if (!clean) return null;
  const stripped = clean.replace(/\s+(?:in|near|at|around)\s+[\w\s,.-]+$/i, '').trim();
  const code = String(countryCode || 'IN').toUpperCase();

  for (const item of UMBRELLA_REGISTRY) {
    if (item.matchRe.test(clean) || (stripped && item.matchRe.test(stripped)) || clean.toLowerCase() === item.key.toLowerCase() || (stripped && stripped.toLowerCase() === item.key.toLowerCase())) {
      const subs =
        item.subcategoriesByCountry[code] ||
        resolveIntlUmbrellaSubs(item.key, code) ||
        item.subcategoriesByCountry.default ||
        [];
      return {
        key: item.key,
        label: item.label,
        isGeneric: true,
        isParticular: false,
        mode: 'umbrella',
        countryCode: code,
        strictFilterRe: item.strictFilterRe,
        rejectRe: item.rejectRe,
        subvectors: subs
      };
    }
  }
  return null;
}

module.exports = { UMBRELLA_REGISTRY, resolveUmbrella };
