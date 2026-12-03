'use strict';

/**
 * server/src/taxonomy/intentDifferentiator.js
 * Universal Business-Model Intent Classifier across all 11 Sovereign Countries:
 * Differentiates:
 *   1. 'service' -> Trades, Contractors, Repairs, Clinics, Lawyers, Salons, Cleaners
 *   2. 'store'   -> Product Retail Stores, Brand Showrooms, Supply Shops, Pharmacies & Shopping Malls
 *                   (including automatic Bare-Product -> Related Stores resolution)
 *   3. 'venue'   -> Hospitals, Schools, Colleges, Hotels, Restaurants, Labs, Gyms
 *   4. 'b2b'     -> Wholesalers, Stockists, Distributors, Manufacturers, Factories
 */

const { EXTRA_PRODUCT_STORES, COMMON_STORE_NOISE_CAT } = require('./extraProductStores');

const TRADE_HARDWARE_COMPAT_CAT_RE = /\b(hardware(?:\s*stores?|\s*shops?)?|building\s*materials?(?:\s*stores?|\s*shops?)?|home\s*improvement(?:\s*stores?)?)\b/i;
const ELECTRONICS_COMPAT_CAT_RE = /\b(electronics?(?:\s*stores?|\s*shops?)?)\b/i;
const NON_MALL_STORE_NOISE_CAT_RE = new RegExp(`\\b(${COMMON_STORE_NOISE_CAT})\\b`, 'i');
const RETAIL_SOFT_NOISE_CAT_RE = /\b(general\s*stores?|kirana|convenience\s*stores?|grocery|supermarkets?|shopping\s*malls?|department\s*stores?|electronics?\s*stores?|electronics?)\b/i;

const EXPLICIT_B2B_RE = /\b(wholesal\w*|distribut\w*|stockist\w*|manufactur\w*|factor(?:y|ies)|mills?|exporter\w*|importer\w*|supplier\w*|bulk(?!\s*bill)|b2b|industrial\s*unit|gro[sß]handel|grossiste|usine|tooling|machin\w*|cnc|equipment|equipamento\w*|min(?:ing|eraç\w*)|processing\s*unit|cold\s*(?:chain|storage))\b/i;
const EXPLICIT_STORE_RE = /\b(stores?|shops?|showrooms?|dealers?|retail\w*|merchants?|malls?|shopping\s*cent(?:er|re)s?|plazas?|supermarkets?|hypermarkets?|mart\b|emporium|outlets?|boutiques?|supply|supplies|warehaus|fachhandel|gesch[aä]ft|kaufhaus|einkaufszentrum|magasin|boutique|centre\s*commercial|off[\s-]*licen[cs]es?|baqala|milk\s*bars?|dispensar(?:y|ies)|souks?)\b/i;
const EXPLICIT_HEALTHCARE_RE = /\b(hospitals?|clinics?|polyclinics?|nursing\s*homes?|medical\s*cent(?:er|re)s?|multi[\s-]*speciali?ty|super[\s-]*speciali?ty|doctors?|physicians?|dentists?|dental|surgeons?|diagnostics?|pathology|scan\s*cent(?:er|re)s?|maternity|ivf|cardiac|oncology|orthoped\w*|ophthalm\w*|neuro\w*|dermatol\w*|pediatr\w*|urgent\s*care|private\s*gp|bulk\s*billing\s*(?:gp|doctor|clinic)|podiatrist\w*|chiropodist\w*|krankenhaus|klinik|kliniken|h[oô]pital|h[oô]pitaux)\b/i;
const EXPLICIT_SERVICE_RE = /\b(services?|plumbers?|plumbing|electricians?|contractors?|repairs?|maintenance|mechanics?|installers?|installation|cleaning|cleaners?|fitters?|pest\s*control|termite|doctors?|physicians?|dentists?|surgeons?|orthodontists?|lawyers?|advocates?|attorneys?|solicitors?|conveyanc\w*|accountants?|consultants?|agencies|agency|packers|movers|removal\w*|salons?|parlours?|spas?|med\s*spas?|architects?|therapists?|chiropractors?|physiotherap\w*|physios?|photographers?|catering|tiffin|technicians?|engineers?|studios?|pilates|yoga|grooming|roasters?|artists?|operators?|instructors?|sweeps?|directors?|inspectors?|glaziers?|locksmiths?|drilling|borewell|renovation|fit[\s-]*out|tradies|sparkies|chipp(?:y|ie|ies)|towing|oil\s*change|lube|bail\s*bonds?|skip\s*hire|dumpster\s*rental|junk\s*removal|pressure\s*wash\w*|panel\s*beaters?|smash\s*repairs?|coaching|tuitions?|typing\s*cent\w*|pro\s*services|company\s*(?:setup|formation)|golden\s*visa|charter|xerox|printing|daycare|tattoo|arborist\w*|tree\s*lopp\w*|fencing|concret\w*|maids?|nann\w*|klempner|elektriker|plombier|[eé]lectricien)\b/i;
const SERVICE_SHOP_RE = /\b(?:oil\s*change|lube|auto\s*repair|car\s*repair|body|panel|tyre\s*repair|muffler|brake|transmission|tint|detailing|barber|print(?:ing)?|xerox|photocopy|copy|repair|tailor|tattoo|alteration|shoe\s*repair|watch\s*repair)\s*shops?\b/i;
const EXPLICIT_VENUE_RE = /\b(schools?|colleges?|universit(?:y|ies)|hotels?|resorts?|restaurants?|cafes?|gyms?|fitness|banquet|schule|[eé]cole)\b/i;

const HEALTHCARE_SECTOR_KEYS = new Set(['hospitals', 'clinics', 'dental', 'diagnostics']);
const SERVICE_SECTOR_KEYS = new Set(['contractors', 'lawyers', 'automotive', 'salons', 'real_estate', 'financial', 'it_software', 'logistics', 'events', 'veterinary', 'travel_tourism']);
const STORE_SECTOR_KEYS = new Set(['pharmacies', 'retail', 'kirana']);
const VENUE_SECTOR_KEYS = new Set(['schools', 'colleges', 'restaurants', 'hotels', 'fitness']);
const B2B_SECTOR_KEYS = new Set(['manufacturing', 'wholesale']);

// Product keywords (when queried bare without 'repair'/'service'/'contractor') -> Related Stores / Showrooms across 11 Nations
const PRODUCT_TO_STORE_REGISTRY = [
  {
    key: 'plumbing_sanitary_products',
    matchRe: /\b(pvc\s*pipes?|cpvc\s*pipes?|upvc\s*pipes?|pipes?\s*(?:and|&)?\s*fittings?|pipes?\s*(?:stores?|shops?|dealers?|suppliers?)|sanitary\s*wares?|sanitary\s*(?:stores?|shops?|showrooms?|dealers?|suppl(?:y|ies))|bathroom\s*fittings?|faucets?|taps?|commodes?|wash\s*basins?|water\s*tanks?|bath\s*tubs?|shower\s*panels?|plumbing\s*(?:materials?|suppl(?:y|ies)|stores?|shops?|showrooms?|dealers?))\b/i,
    label: 'Sanitaryware, Pipe Dealers & Plumbing Stores',
    strictFilterRe: /\b(sanitary\s*(?:wares?|stores?|shops?|showrooms?|mart)?|pipes?|pvcs?|cpvcs?|upvcs?|bathrooms?\s*(?:fittings?|fixtures?|showrooms?|galleries)|plumbing\s*(?:suppl\w*|materials?|stores?|shops?)|faucets?|taps?|commodes?|wash\s*basins?|water\s*tanks?|bath\s*tubs?|shower\s*panels?|jaquar|kohler|hindware|astral\s*pipes?|ashirvad)\b/i,
    compatibleCategoryRe: TRADE_HARDWARE_COMPAT_CAT_RE,
    rejectCategoryRe: NON_MALL_STORE_NOISE_CAT_RE,
    rejectCategorySoftRe: RETAIL_SOFT_NOISE_CAT_RE,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|cctv|furniture|hospital|clinic|pharmacy|chemist|grocery|supermarket|shopping\s*mall|clothing|shoe|jewel|tyre|auto\s*part|electronics?\s*repair|repair\s*shop|croma|bajaj\s*electronics|reliance\s*digital)\b/i,
    byCountry: {
      IN: ['Plumbing Supply Stores', 'Sanitaryware & Bathroom Showrooms', 'PVC & CPVC Pipe Dealers', 'Sintex & Water Tank Dealers'],
      US: ['Plumbing Supply Stores', 'Kitchen & Bath Showrooms', 'Pipe & Valve Supply Houses', 'Faucet & Fixture Showrooms'],
      GB: ['Plumbers Merchants', 'Bathroom Showrooms', 'Pipe & Sanitary Supply Stores', 'Radiator & Boiler Parts Merchants'],
      AU: ['Plumbing Supplies & Trade Stores', 'Bathroom & Tapware Showrooms', 'PVC Pipe & Irrigation Stores'],
      AE: ['Sanitaryware & Bath Showrooms', 'Building Pipe & Valve Suppliers', 'Plumbing Material Trading Stores'],
      default: ['Plumbing Supply Stores', 'Sanitaryware & Bathroom Showrooms', 'PVC & CPVC Pipe Dealers']
    }
  },
  {
    key: 'electrical_lighting_products',
    matchRe: /\b(electricals?|electrical\s*(?:goods|suppl(?:y|ies)|stores?|shops?|showrooms?|dealers?)|cables?\s*(?:and|&)?\s*wires?|switchgears?|mcbs?|led\s*lights?|chandeliers?|inverters?|ups\s*batter(?:y|ies)|solar\s*panels?|generators?|ceiling\s*fans?|electric\s*motors?|lighting\s*(?:stores?|shops?|showrooms?))\b/i,
    label: 'Electrical, Lighting & Power Supply Stores',
    strictFilterRe: /\b(electricals?|electrical\s*(?:goods|suppl\w*|stores?|shops?|showrooms?|wholesal\w*)|lightings?|led\s*lights?|chandeliers?|lamps?|cables?|wires?|switchgears?|mcbs?|inverters?|ups\s*batter(?:y|ies)|solar\s*panels?|generators?|ceiling\s*fans?|electric\s*motors?|havells|polycab|finolex|anchor|luminous|legrand|schneider)\b/i,
    compatibleCategoryRe: /\b(hardware(?:\s*stores?|\s*shops?)?|electronics?(?:\s*stores?|\s*shops?)?|building\s*materials?(?:\s*stores?|\s*shops?)?)\b/i,
    rejectCategoryRe: NON_MALL_STORE_NOISE_CAT_RE,
    rejectCategorySoftRe: RETAIL_SOFT_NOISE_CAT_RE,
    rejectRe: /\b(electronics?\s*repair|repair\s*shop|consumer\s*electronics|bajaj\s*electronics|croma|reliance\s*digital|computer|laptop|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|cctv|furniture|hospital|clinic|pharmacy|grocery|supermarket|shopping\s*mall|clothing|shoe|jewel|tyre|auto\s*part|sanitary|bathroom|pipe)\b/i,
    byCountry: {
      IN: ['Electrical Goods & Cable Stores', 'Lighting & Chandelier Showrooms', 'Inverter, Battery & Solar Dealers', 'Switchgear & Motor Shops'],
      US: ['Electrical Supply Houses', 'Lighting & Ceiling Fan Showrooms', 'Solar & Backup Generator Dealers', 'Wire & Conduit Supply Stores'],
      GB: ['Electrical Wholesalers & Factors', 'Lighting Showrooms', 'Solar & Battery Suppliers', 'Switchgear & Cable Merchants'],
      AU: ['Electrical Wholesalers & Trade Outlets', 'Lighting & Fan Showrooms', 'Solar & Battery Retail Dealers'],
      AE: ['Electrical & Lighting Showrooms', 'Switchgear & Cable Trading Stores', 'LED & Chandelier Galleries'],
      default: ['Electrical Goods & Cable Stores', 'Lighting & Chandelier Showrooms', 'Inverter, Battery & Solar Dealers']
    }
  },
  {
    key: 'paint_waterproofing_chemicals',
    matchRe: /\b(paints?|asian\s*paints?|berger\s*paints?|nerolac|dulux|waterproofing|waterproofing\s*chemicals?|construction\s*chemicals?|wall\s*putt\w*|distempers?|enamels?|primers?|coatings?|pidilite|dr\.?\s*fixit|fosroc|sika|birla\s*opus|jsw\s*paints?|nippon\s*paint|indigo\s*paints?)\b/i,
    label: 'Paint & Waterproofing Chemical Stores',
    strictFilterRe: /\b(paints?|paintings?\s*(?:store|shop|gallery|galleries)|coatings?|waterproof\w*|chem(?:ical|icals)|distempers?|enamels?|primers?|wall\s*putt\w*|dr\.?\s*fixit|asian\s*paints?|berger|nerolac|dulux|pidilite|sika|fosroc|birla\s*opus|jsw\s*paints?|nippon\s*paint|indigo\s*paints?|colour\s*(?:studio|gallery|world|home)|hardware\s*(?:&|and)\s*paints?)\b/i,
    compatibleCategoryRe: /\b(paintings?\s*(?:store|shop|gallery)|hardware(?:\s*stores?|\s*shops?)?|building\s*materials?(?:\s*stores?|\s*shops?)?|home\s*improvement(?:\s*stores?)?|home\s*goods\s*(?:store|shop)|^(?:store|shop|wholesaler|manufacturer|contractor)$|paint\s*(?:manufacturer|contractor|supplier)|decorator)\b/i,
    rejectCategoryRe: NON_MALL_STORE_NOISE_CAT_RE,
    rejectCategorySoftRe: RETAIL_SOFT_NOISE_CAT_RE,
    rejectRe: /\b(book\s*(?:store|shop)|stationery|computer|laptop|mobile\s*phone|electronics|saw\s*mill|timber|seed\s*store|fertilizer|pesticide|pharmacy|chemist|dental|hospital|clinic|doctor|jewell?er|clothing|apparel|shoe\s*store|bakery|restaurant|hotel|shopping\s*mall|croma|repair\s*shop)\b/i,
    byCountry: {
      IN: ['Paint Stores & Asian Paints Dealers', 'Waterproofing Chemical Suppliers', 'Construction Chemical & Wall Putty Dealers', 'Berger Paints & Nerolac Showrooms'],
      US: ['Paint & Coating Stores', 'Waterproofing Supply Centers', 'Architectural Coatings & Primers', 'Commercial Paint Centers'],
      GB: ['Paint & Decorating Centres', 'Waterproofing Specialists', 'Trade Paint Merchants', 'Coating Suppliers'],
      AU: ['Paint & Trade Centres', 'Waterproofing Supplies', 'Protective Coatings Showrooms'],
      AE: ['Paint & Waterproofing Trading Stores', 'Protective Coatings & Construction Chemicals', 'Paint Galleries'],
      default: ['Paint Stores & Dealers', 'Waterproofing Chemical Suppliers', 'Construction Chemical Showrooms']
    }
  },
  {
    key: 'tiles_marble_granite',
    matchRe: /\b(ceramic\s*tiles?|vitrified\s*tiles?|tiles?|marbles?|granites?|natural\s*stones?|quartzs?|slabs?)\b/i,
    label: 'Ceramic Tiles, Marble & Granite Showrooms',
    strictFilterRe: /\b(tiles?|ceramics?|vitrified|marbles?|granites?|natural\s*stones?|quartzs?|stone\s*slabs?|floorings?|kajaria|somany|johnson\s*tiles?|rak\s*ceramics)\b/i,
    compatibleCategoryRe: TRADE_HARDWARE_COMPAT_CAT_RE,
    rejectCategoryRe: NON_MALL_STORE_NOISE_CAT_RE,
    rejectCategorySoftRe: RETAIL_SOFT_NOISE_CAT_RE,
    rejectRe: /\b(saw\s*mill|book\s*store|computer|laptop|mobile|pharmacy|hospital|clinic|clothing|shoe|electronics|croma|shopping\s*mall|repair\s*shop)\b/i,
    byCountry: {
      IN: ['Ceramic Tiles, Marble & Granite Showrooms', 'Vitrified Tile Galleries', 'Natural Stone & Granite Slabs'],
      US: ['Tile & Stone Showrooms', 'Granite & Marble Fabricators', 'Ceramic Tile Supply'],
      GB: ['Tile & Natural Stone Showrooms', 'Granite & Quartz Worktops', 'Porcelain Tile Specialists'],
      AU: ['Tile & Stone Galleries', 'Marble & Granite Showrooms', 'Paver & Tile Stores'],
      AE: ['Marble & Granite Trading Galleries', 'Porcelain & Ceramic Tile Showrooms'],
      default: ['Ceramic Tiles, Marble & Granite Showrooms', 'Tile & Stone Galleries']
    }
  },
  {
    key: 'plywood_laminates_hardware',
    matchRe: /\b(cements?|steel\s*bars?|tmt\s*bars?|plywoods?|laminates?|veneers?|power\s*tools?|hand\s*tools?|hardwares?|hardware\s*(?:stores?|shops?))\b/i,
    label: 'Hardware, Plywood & Building Material Stores',
    strictFilterRe: /\b(hardwares?|plywoods?|laminates?|timbers?|cements?|tmt\s*bars?|steel\s*bars?|veneers?|power\s*tools?|hand\s*tools?|tools?\s*(?:stores?|shops?|cent(?:er|re)s?)|fasteners?|building\s*materials?|plymart)\b/i,
    rejectCategoryRe: NON_MALL_STORE_NOISE_CAT_RE,
    rejectCategorySoftRe: /\b(general\s*stores?|kirana|convenience\s*stores?|grocery|supermarkets?|electronics?\s*stores?|electronics?|electricals?)\b/i,
    rejectRe: /\b(book\s*store|computer|laptop|mobile|pharmacy|hospital|clinic|clothing|shoe|croma|bajaj\s*electronics|reliance\s*digital|shopping\s*mall|repair\s*shop)\b/i,
    byCountry: {
      IN: ['Hardware & Power Tool Stores', 'Plywood, Timber & Laminate Dealers', 'Cement & TMT Steel Stockists'],
      US: ['Hardware & Tool Stores', 'Lumber & Building Supply Yards', 'Fastener & Power Tool Houses'],
      GB: ['Builders Merchants & Hardware', 'Timber & Joinery Supplies', 'Fixings & Fastener Suppliers'],
      AU: ['Hardware & Timber Yards', 'Power Tool & Trade Stores', 'Fastener & Tool Centres'],
      AE: ['Building Materials & Hardware Trading', 'Plywood & Timber Suppliers', 'Fastener & Power Tool Shops'],
      default: ['Hardware & Power Tool Stores', 'Plywood, Timber & Laminate Dealers']
    }
  },
  {
    key: 'computer_it_products',
    matchRe: /\b(computers?|computer\s*(?:store|stores|shop|shops|showroom|showrooms|hardware|accessories|parts?|peripherals?)|laptops?|notebooks?|macbooks?|desktops?|\bpc\b|pcs\b|gaming\s*pcs?|custom\s*pcs?|printers?|scanners?|monitors?|motherboards?|graphics\s*cards?|\bit\s*(?:store|stores|shop|shops|hardware)|computer\s*it)\b/i,
    label: 'Computer, Laptop & IT Hardware Stores',
    strictFilterRe: /\b(computers?|laptops?|notebooks?|macbooks?|desktops?|\bpcs?\b|gaming\s*pcs?|workstations?|it\s*(?:store|shop|hardware|equipment)s?|computer\s*(?:hardware|store|shop)|peripherals?|printers?|scanners?|monitors?|motherboards?|graphics\s*cards?|processors?|\bram\b|\bssd\b|\bgpu\b|routers?|servers?|dell|lenovo|acer|asus|hp\s*world|thinkpad)\b/i,
    compatibleCategoryRe: /\b(electronics?(?:\s*store|\s*shop)?)\b/i,
    rejectCategoryRe: /\b(computer\s*(?:support|repair|consultant|networking|security|service|software\s*store)|software\s*(?:company|training)|computer\s*training|training\s*(?:institute|school|centre|center)|educational\s*(?:institution|centre|center)|academy|institute|repair\s*shop|electronics\s*repair|electrical\s*(?:supply\s*)?(?:store|shop|wholesaler)|lighting\s*store|wholesaler|distributor|school|college|shopping\s*mall|hypermarket|mobile\s*phone\s*store)\b/i,
    rejectCategorySoftRe: /(?:\b(?:general\s*store|kirana|convenience\s*store|grocery|supermarket|sanitary|plywood|bike\s*repair|electronics?\s*store|electronics?)\b|(?<!computer\s)\bhardware(?:\s*store)?\b)/i,
    rejectRe: /\b(electricals?|electrician|cables?\s*(?:and|&)?\s*wires?|switchgear|mcb\b|lighting|led\s*lights?|chandeliers?|inverters?|transformers?|generators?|motor\s*winding|mobile\s*phone|smartphone|cell\s*phone|iphone|tablet|appliance|refrigerator|washing\s*machine|air\s*conditioner|television|\btv\b|home\s*theatre|cctv|security\s*camera|surveillance|speaker|headphone|furniture|hospital|clinic|pharmacy|chemist|grocery|supermarket|shopping\s*mall|hypermarket|clothing|shoe|jewel|mobile\s*(?:store|shop|point)|airtel|jio|vodafone|telecom|computer\s*(?:education|institute|academy|training))\b/i,
    byCountry: {
      IN: ['Computer & Laptop Stores', 'Computer Hardware & Peripheral Shops', 'Gaming PC & Custom Build Stores', 'IT & Networking Equipment Stores'],
      US: ['Computer & Laptop Stores', 'Custom PC & Gaming Builders', 'Computer Parts & Peripheral Stores', 'IT Hardware & Networking Suppliers'],
      GB: ['Computer & Laptop Shops', 'PC Components & Peripheral Stores', 'IT Equipment & Networking Suppliers'],
      AU: ['Computer & IT Retail Stores', 'PC Parts & Peripheral Shops', 'IT Hardware & Networking Suppliers'],
      AE: ['Computer & Laptop Showrooms', 'IT Hardware & Peripheral Stores', 'Gaming PC & Accessory Shops'],
      default: ['Computer & Laptop Stores', 'Computer Hardware & Peripheral Shops', 'IT & Networking Equipment Stores']
    }
  },
  {
    key: 'mobile_phone_products',
    matchRe: /\b(smartphones?|mobile\s*phones?|cell\s*phones?|iphones?|tablets?|mobiles?|mobile\s*(?:shops?|stores?|showrooms?|points?|dealers?))\b/i,
    label: 'Mobile Phone & Smartphone Stores',
    strictFilterRe: /\b(mobiles?(?:\s*(?:stores?|shops?|world|point|zone|galaxy))?|smartphones?|mobile\s*phones?|cell\s*phones?|iphones?|tablets?|telecom|cellular|sangeetha|poorvika|big\s*c\s*mobiles?|oneplus|apple\s*store|samsung\s*smart\s*cafe)\b/i,
    compatibleCategoryRe: ELECTRONICS_COMPAT_CAT_RE,
    rejectCategoryRe: new RegExp(`\\b(mobile\\s*(?:phone\\s*)?repair|phone\\s*repair|computers?\\s*(?:store|shop|hardware)|laptops?\\s*(?:store|shop)|electrical\\s*(?:supply\\s*)?(?:store|shop)|${COMMON_STORE_NOISE_CAT})\\b`, 'i'),
    rejectCategorySoftRe: RETAIL_SOFT_NOISE_CAT_RE,
    rejectRe: /\b(computer|laptop|desktop|\bpc\b|appliance|refrigerator|washing\s*machine|air\s*conditioner|television|\btv\b|cctv|surveillance|security\s*camera|furniture|hospital|clinic|pharmacy|electrical|wiring|repair\s*shop|croma|bajaj\s*electronics|reliance\s*digital|shopping\s*mall)\b/i,
    byCountry: {
      IN: ['Mobile Phone & Smartphone Shops', 'Apple & Samsung Authorized Stores', 'Mobile Accessories & Dealers'],
      US: ['Mobile Phone & Carrier Stores', 'Smartphone & Accessory Retailers', 'Phone & Tablet Outlets'],
      GB: ['Mobile Phone Shops', 'Smartphone & Accessory Stores', 'Mobile Network Boutiques'],
      AU: ['Mobile Phone & Carrier Stores', 'Smartphone Accessory Shops', 'Mobile Retail Stores'],
      AE: ['Smartphone & Gadget Shops', 'Mobile Accessory Stores', 'Phone Trading Stores'],
      default: ['Mobile Phone & Smartphone Shops', 'Smartphone & Accessory Stores', 'Mobile Carrier Outlets']
    }
  },
  {
    key: 'tv_appliance_products',
    matchRe: /\b(televisions?|tvs?|tv\s*showrooms?|refrigerators?|fridges?|washing\s*machines?|air\s*conditioners?|(?:home\s*)?appliances?(?:\s*(?:stores?|shops?|showrooms?|dealers?))?|microwaves?|whitegoods)\b/i,
    label: 'TV, Appliance & Home Electronics Stores',
    strictFilterRe: /\b(televisions?|tvs?|led\s*tvs?|oled|smart\s*tvs?|appliances?|home\s*appliances?|whitegoods?|refrigerators?|fridges?|washing\s*machines?|air\s*conditioners?|microwaves?|kitchen\s*appliances?|croma|reliance\s*digital|bajaj\s*electronics|pai\s*international|harvey\s*norman|currys|best\s*buy)\b/i,
    compatibleCategoryRe: ELECTRONICS_COMPAT_CAT_RE,
    rejectCategoryRe: NON_MALL_STORE_NOISE_CAT_RE,
    rejectCategorySoftRe: RETAIL_SOFT_NOISE_CAT_RE,
    rejectRe: /\b(computer|laptop|desktop|\bpc\b|mobile\s*phone|smartphone|cctv|surveillance|furniture|hospital|clinic|pharmacy|grocery|supermarket|shopping\s*mall|clothing|shoe|jewel|repair\s*shop)\b/i,
    byCountry: {
      IN: ['Electronics & Home Appliance Showrooms', 'TV & Home Entertainment Stores', 'Refrigerator & Washing Machine Dealers', 'AC & Kitchen Appliance Showrooms'],
      US: ['Consumer Electronics & Appliance Stores', 'TV & Home Theater Stores', 'Appliance & Refrigeration Retailers'],
      GB: ['Electrical & Appliance Retailers', 'TV & Audio Visual Shops', 'Whitegoods & Kitchen Appliance Stores'],
      AU: ['Electronics & Whitegoods Stores', 'TV & Home Entertainment Retailers', 'Appliance & Refrigeration Stores'],
      AE: ['Electronics & Appliance Showrooms', 'TV & Home Cinema Stores', 'Kitchen & Home Appliance Trading'],
      default: ['Electronics & Home Appliance Showrooms', 'TV & Home Entertainment Stores', 'Appliance Showrooms']
    }
  },
  {
    key: 'security_cctv_products',
    matchRe: /\b(cctvs?|surveillance\s*(?:cameras?|systems?)?|security\s*(?:cameras?|systems?|dealers?)|biometrics?|access\s*controls?|alarm\s*systems?)\b/i,
    label: 'CCTV & Security System Dealers',
    strictFilterRe: /\b(cctvs?|surveillances?|security\s*(?:cameras?|systems?|dealers?|solutions?)|biometrics?|access\s*controls?|alarms?|hikvision|dahua|cp\s*plus)\b/i,
    compatibleCategoryRe: /\b(electronics?(?:\s*stores?|\s*shops?)?|computers?\s*(?:stores?|shops?|hardware))\b/i,
    rejectCategoryRe: NON_MALL_STORE_NOISE_CAT_RE,
    rejectCategorySoftRe: RETAIL_SOFT_NOISE_CAT_RE,
    rejectRe: /\b(computer|laptop|desktop|\bpc\b|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|furniture|hospital|clinic|pharmacy|croma|shopping\s*mall|repair\s*shop)\b/i,
    byCountry: {
      IN: ['CCTV & Security System Dealers', 'Surveillance Camera Installers', 'Biometric & Access Control Dealers'],
      US: ['Security Camera & Smart Home Stores', 'CCTV & Alarm System Dealers', 'Access Control Installers'],
      GB: ['CCTV & Alarm Supply Shops', 'Security System Installers', 'Access Control Specialists'],
      AU: ['Security & CCTV Dealers', 'Alarm & Surveillance Installers', 'Access Control Suppliers'],
      AE: ['CCTV & Surveillance Dealers', 'Security Systems Trading', 'Access Control & Biometric Suppliers'],
      default: ['CCTV & Security System Dealers', 'Surveillance Installers', 'Access Control Dealers']
    }
  },
  {
    key: 'home_furniture_products',
    matchRe: /\b(furnitures?|sofas?|beds?|mattress(?:es)?|wardrobes?|office\s*chairs?|dining\s*tables?|carpets?|curtains?|blinds?|home\s*decors?|modular\s*kitchens?)\b/i,
    label: 'Furniture, Mattress & Home Decor Showrooms',
    strictFilterRe: /\b(furnitures?|sofas?|mattress(?:es)?|beddings?|wardrobes?|cupboards?|dining\s*tables?|office\s*chairs?|home\s*decors?|furnishings?|curtains?|blinds?|rugs?|carpets?|modular\s*kitchens?|royaloak|ikea|pepperfry|urban\s*ladder|wakefit|kurlon|sleepwell|nilkamal|godrej\s*interio)\b/i,
    rejectCategoryRe: new RegExp(`\\b(hardware\\s*(?:store|shop)|building\\s*materials?|electronics?\\s*store|electrical\\s*(?:supply\\s*)?(?:store|shop)|${COMMON_STORE_NOISE_CAT})\\b`, 'i'),
    rejectCategorySoftRe: RETAIL_SOFT_NOISE_CAT_RE,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|cctv|hospital|clinic|pharmacy|grocery|supermarket|shopping\s*mall|clothing|shoe|jewel|tyre|auto\s*part|sanitary|bathroom|pipe|electronics|croma|bajaj\s*electronics|reliance\s*digital|hardware|repair\s*shop)\b/i,
    byCountry: {
      IN: ['Furniture & Sofa Showrooms', 'Mattress & Bedding Stores', 'Office Furniture Dealers', 'Curtains, Carpets & Home Decor Stores'],
      US: ['Furniture & Living Room Showrooms', 'Mattress & Sleep Stores', 'Office Furniture Outlets', 'Kitchen Cabinets & Home Decor Stores'],
      GB: ['Furniture & Sofa Showrooms', 'Bed & Mattress Shops', 'Fitted Kitchen & Wardrobe Showrooms', 'Curtains, Blinds & Flooring Shops'],
      AU: ['Furniture & Outdoor Living Showrooms', 'Mattress & Bedding Retailers', 'Office Furniture & Fit-out Stores', 'Blinds, Curtains & Rugs Stores'],
      AE: ['Luxury Furniture & Sofa Galleries', 'Mattress & Home Furnishings Stores', 'Office Furniture Showrooms', 'Carpets, Curtains & Decor Boutiques'],
      default: ['Furniture & Sofa Showrooms', 'Mattress & Bedding Stores', 'Office Furniture Dealers', 'Curtains, Carpets & Home Decor Stores']
    }
  },
  {
    key: 'auto_tyre_products',
    matchRe: /\b(car\s*tyres?|tyres?|tires?|alloys?|car\s*batter(?:y|ies)|auto\s*parts?|car\s*parts?|spare\s*parts?|car\s*accessories?|helmets?|lubricants?)\b/i,
    label: 'Tyres, Auto Spare Parts & Accessory Stores',
    strictFilterRe: /\b(tyres?|tires?|alloy\s*wheels?|wheel\s*alignment|auto\s*parts?|car\s*parts?|spare\s*parts?|spares|car\s*accessories?|auto\s*accessories?|car\s*batter(?:y|ies)|helmets?|lubricants?|motor\s*factors?|mrf|apollo\s*tyres?|bridgestone|michelin|ceat|exide|amaron|repco|autozone|advance\s*auto)\b/i,
    rejectCategoryRe: NON_MALL_STORE_NOISE_CAT_RE,
    rejectCategorySoftRe: RETAIL_SOFT_NOISE_CAT_RE,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|cctv|furniture|hospital|clinic|pharmacy|grocery|supermarket|shopping\s*mall|clothing|shoe|jewel|paint|tile|marble|electronics?\s*repair|croma|bajaj\s*electronics|reliance\s*digital)\b/i,
    byCountry: {
      IN: ['Car & Bike Tyre Dealers', 'Automobile Spare Parts Shops', 'Car Accessories & Audio Stores', 'Exide & Amaron Car Battery Dealers'],
      US: ['Tire & Wheel Retailers', 'Auto Parts & Supply Stores', 'Car Audio & Truck Accessory Shops', 'Auto Battery & Oil Stores'],
      GB: ['Tyre & Alloy Wheel Retailers', 'Motor Factors & Car Parts Shops', 'Car Audio & Accessory Stores'],
      AU: ['Tyre & 4x4 Wheel Stores', 'Auto Spare Parts & Repco/Trade Stores', '4WD & Car Accessory Retailers'],
      AE: ['Tyre & Rim Showrooms', 'Auto Spare Parts Trading Shops', 'Car Accessories & Tinting Stores'],
      default: ['Car & Bike Tyre Dealers', 'Automobile Spare Parts Shops', 'Car Accessories & Audio Stores']
    }
  },
  ...EXTRA_PRODUCT_STORES,
  {
    key: 'shopping_malls',
    matchRe: /\b(shopping\s*malls?|malls?|shopping\s*cent(?:er|re)s?|department\s*stores?|hypermarkets?|supermarkets?|grocer(?:y|ies)|grocery\s*stores?)\b/i,
    label: 'Shopping Malls, Supermarkets & Department Stores',
    strictFilterRe: /\b(malls?|shopping\s*cent(?:er|re)s?|plazas?|gallerias?|department\s*stores?|hypermarkets?|supermarkets?|grocer(?:y|ies)|megamarts?|westfield|lulu|carrefour|walmart|target|tesco|sainsbury|woolworths|coles|dmart|reliance\s*fresh|more\s*supermarket)\b/i,
    rejectCategoryRe: /\b(computer\s*(?:store|shop)|laptop\s*(?:store|shop)|mobile\s*phone\s*(?:store|shop)|pharmacy|chemist|hospital|clinic|dentist|repair\s*shop)\b/i,
    rejectRe: /\b(computer\s*(?:store|shop)|laptop\s*(?:store|shop)|mobile\s*phone\s*(?:store|shop)|pharmacy|chemist|hospital|clinic|dentist|tyre|auto\s*part|repair\s*shop)\b/i,
    byCountry: {
      IN: ['Shopping Malls & Plazas', 'Hypermarkets & Supermarkets', 'Kirana & Provision Superstores', 'Department Stores'],
      US: ['Shopping Malls & Lifestyle Centers', 'Department Stores', 'Supermarkets & Grocery Chains', 'Warehouse Clubs'],
      GB: ['Shopping Centres & Arcades', 'Department Stores', 'Supermarkets & Food Halls'],
      AU: ['Shopping Centres & Plazas', 'Department Stores', 'Supermarkets & Fresh Food Markets'],
      AE: ['Mega Shopping Malls & Plazas', 'Hypermarkets & Supermarkets', 'Department & Lifestyle Stores'],
      default: ['Shopping Malls & Plazas', 'Department & Lifestyle Stores', 'Supermarkets & Hypermarkets']
    }
  },
  {
    key: 'medical_pharma_products',
    matchRe: /\b(medicines?|pharmaceuticals?|surgical\s*equipments?|wheelchairs?|hearing\s*aids?|medical\s*devices?|medical\s*suppl(?:y|ies))\b/i,
    label: 'Pharmacies, Surgical Supply & Medical Stores',
    strictFilterRe: /\b(pharmac(?:y|ies)|chemists?|drugstores?|apothek\w*|surgicals?|medical\s*(?:stores?|shops?|suppl\w*)|wheelchairs?|hearing\s*aids?|apollo\s*pharmacy|medplus|cvs|walgreens|boots|chemist\s*warehouse)\b/i,
    rejectCategoryRe: NON_MALL_STORE_NOISE_CAT_RE,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|furniture|grocery|supermarket|shopping\s*mall|clothing|shoe|jewel|tyre|auto\s*part|hardware|paint|tile|hospital|clinic|dentist|eye\s*hospital|veterinar|repair\s*shop)\b/i,
    byCountry: {
      IN: ['Medical Stores & Chemists', '24/7 Pharmacies', 'Surgical & Hospital Supply Stores', 'Hearing Aid & Mobility Stores'],
      US: ['Retail Pharmacies & Drugstores', 'Medical Supply & Mobility Stores', 'Hearing Aid Centers'],
      GB: ['Chemists & Community Pharmacies', 'Mobility & Medical Equipment Shops', 'Hearing Care Retailers'],
      AU: ['Chemists & Discount Pharmacies', 'Medical & Mobility Supply Stores', 'Hearing Clinics & Retailers'],
      AE: ['Pharmacies & Medical Stores', 'Surgical & Clinic Supply Dealers', 'Optical & Hearing Aid Stores'],
      default: ['Retail Pharmacies & Medical Stores', 'Surgical & Medical Equipment Stores', 'Hearing Aid & Mobility Stores']
    }
  }
];

const NON_SERVICE_RETAIL_RE = /\b(plumbing\s*supply\s*store|bathroom\s*supply\s*store|hardware\s*(?:store|shop)|paint\s*store|tile\s*(?:store|showroom)|mirror\s*shop|electric\s*motor\s*store|electrical\s*(?:supply|goods)\s*(?:store|shop)|building\s*materials?\s*(?:store|shop)|home\s*goods\s*store|electronics\s*store|beauty\s*supply\s*(?:store|shop)|salon\s*equipment|cosmetic\s*(?:store|shop|wholesale)|sanitary\s*ware\s*(?:store|shop|showroom|dealer)|pipe\s*(?:dealer|supplier|distributor|wholesaler|store|shop)|water\s*tank\s*(?:dealer|supplier|store|shop)|water\s*pump\s*(?:supplier|dealer)|pump\s*(?:supplier|dealer)|plymart|brand\s*store|shopping\s*mall|supermarket|hypermarket|department\s*store|retail\s*store|showroom)\b/i;

const NON_ENGLISH_STORE_RE = /(దుకాణం|సరఫరా|స్టోర్|షాప్|డీలర్|షోరూమ్|दुकान|स्टोर|हार्डवेयर|सैनिटरी|डीलर|शोरूम|सप्लायर|متجر|محل|بيع|معرض|توريد|مستلزمات\s+السباكة|أدوات\s+صحية)/;

const GENERIC_NON_SERVICE_CAT_TOKEN_RE = /\b(suppliers?|dealers?|distributors?|wholesalers?|stockists?|manufacturers?|traders?|stores?|showrooms?|malls?|supermarkets?|hypermarkets?|emporiums?|outlets?|boutiques?|marts?)\b/i;
const GENERIC_SHOP_RE = /\bshops?\b/i;
const ALLOWED_SHOP_SERVICE_CAT_RE = /\b(barber\s*shop|auto\s*(?:repair|body)\s*shop|car\s*(?:repair|body)\s*shop|motorcycle\s*repair\s*shop|machine\s*shop|fabrication\s*shop|welding\s*shop|print\s*shop|repair\s*shop|mechanic\s*shop)\b/i;
const SERVICE_EXEMPT_KEYS = new Set(['automotive', 'salons', 'solar_energy', 'contractors', 'manufacturing', 'wholesale', 'it_software']);
const PLUMBING_NON_SERVICE_NAME_RE = /\b(sanitary\s*(?:ware|mart|store|shop|showroom)|sanitations?|pvc\s*products|pipe\s*fittings?\s*store|water\s*tank\s*(?:dealer|supply|supplier)|bathroom\s*(?:supply|fittings?|gallery)|tiles?\s*(?:&|and)\s*sanitary|hardware\s*(?:&|and)\s*sanitary|paints?\s*(?:&|and)\s*(?:pipe|sanitary|hardware)|colourideas|plymart|brand\s*store|tools\s*on\s*rent)\b/i;

function getLocalizedStoreSubs(entry, countryCode = 'IN') {
  const cc = String(countryCode || 'IN').toUpperCase();
  const map = entry.byCountry || {};
  return map[cc] || map.default || [];
}

function detectIntentAndProduct(rawQuery = '', countryCode = 'IN') {
  const q = String(rawQuery || '').trim();
  const lower = q.toLowerCase();
  const cc = String(countryCode || 'IN').toUpperCase();

  if (EXPLICIT_B2B_RE.test(lower)) {
    return { intentType: 'b2b', businessModelLabel: 'Wholesale & Manufacturing', isProductQuery: false, matchedProduct: null };
  }

  const storeQualified = EXPLICIT_STORE_RE.test(lower) || /\bsuppl(?:y|ies)\b/i.test(lower);
  const serviceIntentWord = /\b(repairs?|services?|installation|installers?|maintenance|contractors?|mechanics?|technicians?|fitters?|cleaners?|layers?|polishers?|washing|plumbers?|electricians?|operators?|instructors?|sweeps?|artists?)\b/i.test(lower);

  for (const prod of PRODUCT_TO_STORE_REGISTRY) {
    if (prod.matchRe.test(lower) && (!EXPLICIT_SERVICE_RE.test(lower) || (storeQualified && !serviceIntentWord))) {
      const countrySubs = getLocalizedStoreSubs(prod, cc);
      const allCountryLeaves = Object.values(prod.byCountry || {}).flat().map((s) => String(s || '').toLowerCase());
      const matchesExplicitLeaf = allCountryLeaves.includes(lower)
        || (prod.key === 'paint_waterproofing_chemicals' && /\b(?:asian\s*paints?|berger|nerolac|dulux|birla\s*opus|jsw\s*paints?|nippon\s*paint|pidilite|dr\.?\s*fixit|fosroc|sika)\b/i.test(lower) && !/\ball\b/i.test(lower));
      return {
        intentType: 'store',
        businessModelLabel: 'Product Store / Showroom',
        isProductQuery: true,
        matchedProduct: {
          ...prod,
          isLeafQuery: matchesExplicitLeaf,
          subvectors: matchesExplicitLeaf ? [q] : countrySubs
        }
      };
    }
  }

  if (EXPLICIT_HEALTHCARE_RE.test(lower)) {
    return { intentType: 'healthcare', businessModelLabel: 'Healthcare & Medical', isProductQuery: false, matchedProduct: null };
  }
  if (EXPLICIT_SERVICE_RE.test(lower) || SERVICE_SHOP_RE.test(lower)) {
    return { intentType: 'service', businessModelLabel: 'Service & Trades', isProductQuery: false, matchedProduct: null };
  }
  if (EXPLICIT_STORE_RE.test(lower)) {
    return { intentType: 'store', businessModelLabel: 'Store, Showroom & Mall', isProductQuery: false, matchedProduct: null };
  }
  if (EXPLICIT_VENUE_RE.test(lower)) {
    return { intentType: 'venue', businessModelLabel: 'Hospitality & Institutions', isProductQuery: false, matchedProduct: null };
  }
  return { intentType: 'service', businessModelLabel: 'Service & Businesses', isProductQuery: false, matchedProduct: null };
}

function resolveIntentForUmbrellaKey(key) {
  if (HEALTHCARE_SECTOR_KEYS.has(key)) return 'healthcare';
  if (B2B_SECTOR_KEYS.has(key)) return 'b2b';
  if (STORE_SECTOR_KEYS.has(key)) return 'store';
  if (VENUE_SECTOR_KEYS.has(key)) return 'venue';
  if (SERVICE_SECTOR_KEYS.has(key)) return 'service';
  return 'service';
}

function isServiceStoreMismatch(lead, specificity) {
  if (!lead || (specificity?.intentType !== 'service' && specificity?.intentType !== 'healthcare')) return false;
  const cat = String(lead.category || '').trim();
  const name = String(lead.name || '').trim();
  const sub = String(lead.subcategory || '').trim();
  const combined = `${cat} ${name} ${sub}`;
  // Reject explicit retail stores/showrooms/malls when searching purely for a Service
  if (cat && (NON_SERVICE_RETAIL_RE.test(cat) || NON_ENGLISH_STORE_RE.test(cat))) return true;
  if (/\b(plymart|brand\s*store|sanitary\s*showroom|shopping\s*mall|supermarket|hypermarket)\b/i.test(name)) return true;

  if (!SERVICE_EXEMPT_KEYS.has(specificity.key)) {
    if (cat && GENERIC_NON_SERVICE_CAT_TOKEN_RE.test(cat)) {
      const hasExplicitTradeService = /\b(contractors?|installers?|repairs?|maintenance|cleaning)\b/i.test(cat);
      if (!hasExplicitTradeService || specificity.key === 'plumbing_trades') return true;
    }
    if (cat && GENERIC_SHOP_RE.test(cat) && !ALLOWED_SHOP_SERVICE_CAT_RE.test(cat)) {
      return true;
    }
  }

  if (specificity.key === 'plumbing_trades') {
    if (/\b(bathroom\s*(?:supply|fitting|accessory)|plumbing\s*supply|pipe\s*(?:dealer|supplier|trader|wholesaler)|sanitary\s*(?:ware|store|shop|mart|dealer)|water\s*tank\s*(?:dealer|supplier)|water\s*pump\s*(?:supplier|dealer)|pump\s*(?:supplier|dealer))\b/i.test(combined)) {
      return true;
    }
    if (PLUMBING_NON_SERVICE_NAME_RE.test(name) && !/\b(plumb\w*|drain\w*|septic|leak\w*)\b/i.test(cat)) {
      return true;
    }
  }
  return false;
}

function shouldRejectByCrossDomain(lead, nameWithoutLandmark, specificity) {
  if (!specificity?.rejectRe) return false;
  const rawName = String(lead?.name || '').trim();
  const rawCat = String(lead?.category || '').trim();
  const rejectTarget = `${rawName} ${rawCat}`.toLowerCase();
  if (!specificity.rejectRe.test(rejectTarget)) return false;

  // Never relax store/retail/supplier rejection on service queries
  if (isServiceStoreMismatch(lead, specificity)) return true;

  if ((specificity.intentType === 'service' || specificity.intentType === 'healthcare') && specificity.strictFilterRe) {
    const hardIncompatibleCatRe = /\b(hospital|clinic|dental|dentist|optician|school|college|university|restaurant|hotel|beauty\s*salon|barber|lawyer|attorney|real\s*estate|apartment\s*(?:building|complex)|housing\s*society|public\s*bathroom|public\s*toilet|restroom)\b/i;
    if (rawCat && hardIncompatibleCatRe.test(rawCat)) return true;

    // 1. Authentic category matches target service (e.g. "Plumber" or "Plumbers, Grouting Contractors" with "Apartment" in name)
    if (rawCat && specificity.strictFilterRe.test(rawCat)) {
      return false;
    }

    // 2. Multi-trade residential contractor whose business name explicitly advertises the searched service (e.g. "Arun electrician & plumber works")
    const tradeCompanionCatRe = /\b(electrician|electrical\s*installation|handyman|custom\s*home\s*builder|contractor|carpenter|painter|tile\s*contractor|masonry|maintenance|plumber|plumbing|waterproofing|roofing|hvac|air\s*conditioning|cleaning)\b/i;
    if (specificity.strictFilterRe.test(nameWithoutLandmark || rawName) && (!rawCat || tradeCompanionCatRe.test(rawCat))) {
      return false;
    }
  }

  return true;
}

module.exports = {
  PRODUCT_TO_STORE_REGISTRY,
  NON_SERVICE_RETAIL_RE,
  detectIntentAndProduct,
  resolveIntentForUmbrellaKey,
  isServiceStoreMismatch,
  shouldRejectByCrossDomain
};
