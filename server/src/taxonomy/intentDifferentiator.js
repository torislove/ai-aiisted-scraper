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

const EXPLICIT_B2B_RE = /\b(wholesal\w*|distribut\w*|stockist\w*|manufactur\w*|factor(?:y|ies)|mills?|exporter\w*|importer\w*|supplier\w*|bulk\b|b2b|industrial\s*unit|gro[sß]handel|grossiste|usine|tooling|machin\w*|cnc|equipment|equipamento\w*|min(?:ing|eraç\w*)|processing\s*unit|cold\s*chain)\b/i;
const EXPLICIT_STORE_RE = /\b(stores?|shops?|showrooms?|dealers?|retail\w*|merchants?|malls?|shopping\s*cent(?:er|re)s?|plazas?|supermarkets?|hypermarkets?|mart\b|emporium|outlets?|boutiques?|supply|supplies|warehaus|fachhandel|gesch[aä]ft|kaufhaus|einkaufszentrum|magasin|boutique|centre\s*commercial)\b/i;
const EXPLICIT_HEALTHCARE_RE = /\b(hospitals?|clinics?|polyclinics?|nursing\s*homes?|medical\s*cent(?:er|re)s?|multi[\s-]*speciali?ty|super[\s-]*speciali?ty|doctors?|physicians?|dentists?|dental|surgeons?|diagnostics?|pathology|scan\s*cent(?:er|re)s?|maternity|ivf|cardiac|oncology|orthoped\w*|ophthalm\w*|neuro\w*|dermatol\w*|pediatr\w*|krankenhaus|klinik|kliniken|h[oô]pital|h[oô]pitaux)\b/i;
const EXPLICIT_SERVICE_RE = /\b(services?|plumbers?|plumbing|electricians?|contractors?|repairs?|maintenance|mechanics?|installers?|installation|cleaning|pest\s*control|doctors?|physicians?|dentists?|surgeons?|lawyers?|advocates?|attorneys?|solicitors?|accountants?|consultants?|agencies|agency|packers|movers|salons?|parlours?|spas?|architects?|therapists?|photographers?|catering|technicians?|engineers?|studios?|pilates|yoga|grooming|roasters?|klempner|elektriker|plombier|[eé]lectricien)\b/i;
const EXPLICIT_VENUE_RE = /\b(schools?|colleges?|universit(?:y|ies)|hotels?|resorts?|restaurants?|cafes?|gyms?|fitness|banquet|schule|[eé]cole)\b/i;

const HEALTHCARE_SECTOR_KEYS = new Set(['hospitals', 'clinics', 'dental', 'diagnostics']);
const SERVICE_SECTOR_KEYS = new Set(['contractors', 'lawyers', 'automotive', 'salons', 'real_estate', 'financial', 'it_software', 'logistics', 'events', 'veterinary']);
const STORE_SECTOR_KEYS = new Set(['pharmacies', 'retail']);
const VENUE_SECTOR_KEYS = new Set(['schools', 'colleges', 'restaurants', 'hotels', 'fitness']);
const B2B_SECTOR_KEYS = new Set(['manufacturing', 'wholesale']);

// Product keywords (when queried bare without 'repair'/'service'/'contractor') -> Related Stores / Showrooms across 11 Nations
const PRODUCT_TO_STORE_REGISTRY = [
  {
    key: 'plumbing_sanitary_products',
    matchRe: /\b(pvc\s*pipes?|cpvc\s*pipes?|upvc\s*pipes?|pipes?\s*(?:and|&)?\s*fittings?|pipes?\s*(?:store|shop|dealer|supplier)|sanitary\s*ware|sanitary\s*(?:store|stores|shop|shops|showroom|dealers?|suppl(?:y|ies))|bathroom\s*fittings?|faucets?|taps?|commode|wash\s*basin|water\s*tanks?|bath\s*tubs?|shower\s*panels?|plumbing\s*(?:materials?|suppl(?:y|ies)|store|stores|shop|shops|showroom|dealers?))\b/i,
    label: 'Sanitaryware, Pipe Dealers & Plumbing Stores',
    strictFilterRe: /(sanitary|pipe|pvc|cpvc|hardware|bathroom|plumbing\s*suppl|faucet|tile|ceramic|building\s*material|store|shop|showroom|dealer|merchant)/i,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|cctv|furniture|hospital|clinic|pharmacy|chemist|grocery|supermarket|clothing|shoe|jewel|tyre|auto\s*part)\b/i,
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
    matchRe: /\b(electrical\s*(?:goods|suppl(?:y|ies)|store|stores|shop|shops|showroom|showrooms|dealers?)|cables?\s*(?:and|&)?\s*wires?|switchgear|mcb|led\s*lights?|chandeliers?|inverters?|ups\s*batter(?:y|ies)|solar\s*panels?|generators?|fans?|motors?)\b/i,
    label: 'Electrical, Lighting & Power Supply Stores',
    strictFilterRe: /(electr|light|cable|wire|switch|led|chandelier|inverter|battery|solar|generator|hardware|store|shop|showroom|dealer)/i,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|cctv|furniture|hospital|clinic|pharmacy|grocery|supermarket|clothing|shoe|jewel|tyre|auto\s*part|sanitary|bathroom|pipe)\b/i,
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
    matchRe: /\b(paints?|asian\s*paints?|berger\s*paints?|nerolac|dulux|waterproofing|waterproofing\s*chemicals?|construction\s*chemicals?|wall\s*putty|distemper|enamel|primer|coatings?|pidilite|dr\.?\s*fixit|fosroc|sika)\b/i,
    label: 'Paint & Waterproofing Chemical Stores',
    strictFilterRe: /(?:paint|coating|waterproof|chemi|distemper|enamel|primer|wall\s*putty|dr\.?\s*fixit|asian\s*paints?|berger|nerolac|dulux|pidilite|sika|fosroc|hardware\s*(?:&|and)\s*paint)/i,
    // Hardware and building-material shops legitimately stock paint, waterproofing and construction chemicals.
    // Allow those generic category labels when the business name itself matches the product terms above.
    compatibleCategoryRe: /\b(?:paint|coating|waterproof\w*|chemi\w*|hardware|building\s*materials?|construction|cement|suppl(?:y|ier)s?|wholesal\w*|dealer)\b/i,
    rejectRe: /(?:book\s*(?:store|shop)|stationery|computer|laptop|mobile\s*phone|electronics|saw\s*mill|timber|seed\s*store|fertilizer|pesticide|pharmacy|chemist|dental|hospital|clinic|doctor|jewell?er|clothing|apparel|shoe\s*store|bakery|restaurant|hotel)/i,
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
    matchRe: /\b(ceramic\s*tiles?|vitrified\s*tiles?|tiles?|marble|granite|natural\s*stone|quartz|slabs?)\b/i,
    label: 'Ceramic Tiles, Marble & Granite Showrooms',
    strictFilterRe: /(tile|ceramic|marble|granite|stone|quartz|flooring|slab|showroom|dealer|merchant)/i,
    rejectRe: /(saw\s*mill|book\s*store|computer|laptop|mobile|pharmacy|hospital|clinic|clothing|shoe)/i,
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
    matchRe: /\b(cement|steel\s*bars?|tmt\s*bars?|plywood|laminates?|veneer|tools?|power\s*tools?|hardware)\b/i,
    label: 'Hardware, Plywood & Building Material Stores',
    strictFilterRe: /(hardware|plywood|laminate|timber|cement|steel|tool|power\s*tool|building\s*material|store|shop|showroom|dealer)/i,
    rejectRe: /(book\s*store|computer|laptop|mobile|pharmacy|hospital|clinic|clothing|shoe)/i,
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
    matchRe: /\b(computers?|computer\s*(?:store|stores|shop|shops|showroom|showrooms|hardware|accessories|parts?|peripherals?)|laptops?|desktops?|\bpc\b|pcs\b|gaming\s*pcs?|custom\s*pcs?|printers?|scanners?|monitors?|motherboards?|graphics\s*cards?|\bit\s*(?:store|stores|shop|shops|hardware)|computer\s*it)\b/i,
    label: 'Computer, Laptop & IT Hardware Stores',
    strictFilterRe: /(computer|laptop|desktop|\bpc\b|gaming\s*pc|workstation|it\s*(?:store|shop|hardware|equipment)|computer\s*hardware|peripheral|printer|scanner|monitor|motherboard|graphics\s*card|processor|\bram\b|ssd|router|server|electronics\s*(?:store|shop|showroom|retailer|dealer)|electronics|shopping\s*mall|hypermarket)/i,
    rejectCategoryRe: /\b(computer\s*(?:support|repair|consultant|networking|security|service|software\s*store)|software\s*(?:company|training)|computer\s*training|training\s*(?:institute|school|centre|center)|educational\s*(?:institution|centre|center)|academy|institute|repair\s*shop|electronics\s*repair|wholesaler|distributor|school|college)\b/i,
    rejectCategorySoftRe: /\b(hardware\s*store|hardware|general\s*store|kirana|convenience\s*store|grocery|supermarket|sanitary|plywood|bike\s*repair)\b/i,
    rejectRe: /\b(mobile\s*phone|smartphone|cell\s*phone|iphone|tablet|appliance|refrigerator|washing\s*machine|air\s*conditioner|television|\btv\b|home\s*theatre|cctv|security\s*camera|surveillance|speaker|headphone|furniture|hospital|clinic|pharmacy|chemist|grocery|supermarket|clothing|shoe|jewel|mobile\s*(?:store|shop|point)|airtel|jio|vodafone|telecom|computer\s*(?:education|institute|academy|training))\b/i,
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
    matchRe: /\b(smartphones?|mobile\s*phones?|cell\s*phones?|iphones?|tablets?)\b/i,
    label: 'Mobile Phone & Smartphone Stores',
    strictFilterRe: /(mobile|smartphone|iphone|cell\s*phone|phone|tablet|gadget|telecom|cellular)/i,
    rejectRe: /\b(computer|laptop|desktop|\bpc\b|appliance|refrigerator|washing\s*machine|air\s*conditioner|television|\btv\b|home\s*theatre|cctv|surveillance|security\s*camera|furniture|hospital|clinic|pharmacy)\b/i,
    byCountry: {
      IN: ['Mobile Phone & Smartphone Shops', 'Apple & Samsung Authorized Stores', 'Mobile Accessories & Repair Shops'],
      US: ['Mobile Phone & Carrier Stores', 'Smartphone & Accessory Retailers', 'Phone Repair & Unlock Shops'],
      GB: ['Mobile Phone Shops', 'Smartphone & Accessory Stores', 'Phone Repair Centres'],
      AU: ['Mobile Phone & Carrier Stores', 'Smartphone Accessory Shops', 'Phone Repair Stores'],
      AE: ['Smartphone & Gadget Shops', 'Mobile Accessory Stores', 'Phone Trading & Repair Shops'],
      default: ['Mobile Phone & Smartphone Shops', 'Smartphone & Accessory Stores', 'Phone Repair Shops']
    }
  },
  {
    key: 'tv_appliance_products',
    matchRe: /\b(televisions?|tvs?|refrigerators?|washing\s*machines?|air\s*conditioners?|home\s*appliances?|microwaves?)\b/i,
    label: 'TV, Appliance & Home Electronics Stores',
    strictFilterRe: /(television|\btv\b|led|lcd|oled|appliance|refrigerator|washing\s*machine|air\s*conditioner|\bac\b|microwave|kitchen\s*appliance|electronics|home\s*entertainment|camera)/i,
    rejectRe: /\b(computer|laptop|desktop|\bpc\b|mobile\s*phone|smartphone|cctv|surveillance|furniture|hospital|clinic|pharmacy|grocery|supermarket|clothing|shoe|jewel)\b/i,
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
    matchRe: /\b(cctv|surveillance\s*(?:camera|system)?|security\s*(?:camera|system|dealer)|biometric|access\s*control|alarm\s*system)\b/i,
    label: 'CCTV & Security System Dealers',
    strictFilterRe: /(cctv|surveillance|security\s*(?:camera|system|dealer|solution)|biometric|access\s*control|alarm)/i,
    rejectRe: /\b(computer|laptop|desktop|\bpc\b|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|furniture|hospital|clinic|pharmacy)\b/i,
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
    matchRe: /\b(furniture|sofas?|beds?|mattress(?:es)?|wardrobes?|office\s*chairs?|dining\s*tables?|carpets?|curtains?|blinds?|home\s*decor|modular\s*kitchen)\b/i,
    label: 'Furniture, Mattress & Home Decor Showrooms',
    strictFilterRe: /(furniture|sofa|mattress|bed|decor|furnishing|curtain|carpet|kitchen|interior|showroom|store|shop)/i,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|cctv|hospital|clinic|pharmacy|grocery|supermarket|clothing|shoe|jewel|tyre|auto\s*part|sanitary|bathroom|pipe)\b/i,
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
    matchRe: /\b(car\s*tyres?|tires?|alloys?|car\s*batter(?:y|ies)|auto\s*parts?|spare\s*parts?|car\s*accessories?|helmets?|lubricants?)\b/i,
    label: 'Tyres, Auto Spare Parts & Accessory Stores',
    strictFilterRe: /(tyre|tire|wheel|auto\s*part|spare|accessor|battery|helmet|lubricant|alloy|motor|store|shop|dealer)/i,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|cctv|furniture|hospital|clinic|pharmacy|grocery|supermarket|clothing|shoe|jewel|paint|tile|marble)\b/i,
    byCountry: {
      IN: ['Car & Bike Tyre Dealers', 'Automobile Spare Parts Shops', 'Car Accessories & Audio Stores', 'Exide & Amaron Car Battery Dealers'],
      US: ['Tire & Wheel Retailers', 'Auto Parts & Supply Stores', 'Car Audio & Truck Accessory Shops', 'Auto Battery & Oil Stores'],
      GB: ['Tyre & Alloy Wheel Retailers', 'Motor Factors & Car Parts Shops', 'Car Audio & Accessory Stores'],
      AU: ['Tyre & 4x4 Wheel Stores', 'Auto Spare Parts & Repco/Trade Stores', '4WD & Car Accessory Retailers'],
      AE: ['Tyre & Rim Showrooms', 'Auto Spare Parts Trading Shops', 'Car Accessories & Tinting Stores'],
      default: ['Car & Bike Tyre Dealers', 'Automobile Spare Parts Shops', 'Car Accessories & Audio Stores']
    }
  },
  {
    key: 'fashion_jewel_retail_products',
    matchRe: /\b(gold\s*jewel\w*|diamonds?|jewel\w*|sarees?|bridal\s*wear|clothes|apparel|garments?|shoes|footwear|sneakers?|watches?|eyewear|spectacles?|sunglasses?|cosmetics?|perfumes?|toys?|stationery|books)\b/i,
    label: 'Jewellery, Fashion, Footwear & Lifestyle Stores',
    strictFilterRe: /(jewel|gold|diamond|saree|bridal|cloth|apparel|fashion|boutique|garment|shoe|footwear|watch|optic|eyewear|spectacle|cosmetic|perfume|toy|book|stationery|store|shop|showroom|mall)/i,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|refrigerator|washing\s*machine|television|\btv\b|cctv|furniture|hospital|clinic|pharmacy|tyre|auto\s*part|sanitary|bathroom|pipe|cement|steel)\b/i,
    byCountry: {
      IN: ['Jewellery & Gold Showrooms', 'Saree, Ethnic & Apparel Stores', 'Footwear & Shoe Stores', 'Optical, Eyewear & Watch Showrooms'],
      US: ['Fine Jewelry & Watch Stores', 'Apparel & Boutique Stores', 'Shoe & Sneaker Retailers', 'Optical & Eyewear Boutiques'],
      GB: ['Jewellers & Watch Boutiques', 'Clothing & Fashion Stores', 'Footwear Retailers', 'Opticians & Eyewear Shops'],
      AU: ['Jewellery & Diamond Showrooms', 'Fashion & Apparel Boutiques', 'Footwear & Surf Stores', 'Optical & Eyewear Stores'],
      AE: ['Gold Souk & Fine Jewellery Galleries', 'Luxury Fashion & Abaya Boutiques', 'Perfume, Oud & Cosmetics Stores', 'Watch & Eyewear Showrooms'],
      default: ['Jewellery & Gold Showrooms', 'Clothing, Saree & Apparel Stores', 'Footwear & Shoe Stores', 'Optical, Eyewear & Watch Showrooms']
    }
  },
  {
    key: 'shopping_malls',
    matchRe: /\b(shopping\s*malls?|malls?|shopping\s*cent(?:er|re)s?|department\s*stores?|hypermarkets?|supermarkets?|grocer(?:y|ies))\b/i,
    label: 'Shopping Malls, Supermarkets & Department Stores',
    strictFilterRe: /(mall|shopping\s*cent(?:er|re)|plaza|galleria|department\s*store|hypermarket|supermarket|grocery|mart|megamart)/i,
    rejectRe: /\b(computer\s*(?:store|shop)|laptop\s*(?:store|shop)|mobile\s*phone\s*(?:store|shop)|pharmacy|chemist|hospital|clinic|dentist|tyre|auto\s*part)\b/i,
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
    matchRe: /\b(medicines?|pharmaceuticals?|surgical\s*equipment|wheelchairs?|hearing\s*aids?|medical\s*devices?|medical\s*supplies?|pet\s*food)\b/i,
    label: 'Pharmacies, Surgical Supply & Medical Stores',
    strictFilterRe: /(pharmac|chemist|drugstore|surgical|medical\s*store|medical\s*suppl|wheelchair|hearing\s*aid|pet\s*food|pet\s*shop)/i,
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|furniture|grocery|supermarket|clothing|shoe|jewel|tyre|auto\s*part|hardware|paint|tile|hospital|clinic|dentist|eye\s*hospital)\b/i,
    byCountry: {
      IN: ['Medical Stores & Chemists', '24/7 Pharmacies', 'Surgical & Hospital Supply Stores', 'Hearing Aid & Mobility Stores'],
      US: ['Retail Pharmacies & Drugstores', 'Medical Supply & Mobility Stores', 'Hearing Aid Centers', 'Pet Food & Supply Stores'],
      GB: ['Chemists & Community Pharmacies', 'Mobility & Medical Equipment Shops', 'Hearing Care Retailers', 'Pet Supply Stores'],
      AU: ['Chemists & Discount Pharmacies', 'Medical & Mobility Supply Stores', 'Hearing Clinics & Retailers', 'Pet Supply Superstores'],
      AE: ['Pharmacies & Medical Stores', 'Surgical & Clinic Supply Dealers', 'Optical & Hearing Aid Stores'],
      default: ['Retail Pharmacies & Medical Stores', 'Surgical & Medical Equipment Stores', 'Hearing Aid & Mobility Stores']
    }
  }
];

const NON_SERVICE_RETAIL_RE = /\b(plumbing\s*supply\s*store|bathroom\s*supply\s*store|hardware\s*(?:store|shop)|paint\s*store|tile\s*(?:store|showroom)|mirror\s*shop|electric\s*motor\s*store|electrical\s*(?:supply|goods)\s*(?:store|shop)|building\s*materials?\s*(?:store|shop)|home\s*goods\s*store|electronics\s*store|sanitary\s*ware\s*(?:store|shop|showroom|dealer)|pipe\s*(?:dealer|supplier|distributor|wholesaler|store|shop)|water\s*tank\s*(?:dealer|supplier|store|shop)|water\s*pump\s*(?:supplier|dealer)|pump\s*(?:supplier|dealer)|plymart|brand\s*store|shopping\s*mall|supermarket|hypermarket|department\s*store|retail\s*store|showroom)\b/i;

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
  const serviceIntentWord = /\b(repairs?|services?|installation|maintenance|contractors?|mechanics?|technicians?|fitters?|layers?|plumbers?|electricians?)\b/i.test(lower);

  for (const prod of PRODUCT_TO_STORE_REGISTRY) {
    if (prod.matchRe.test(lower) && (!EXPLICIT_SERVICE_RE.test(lower) || (storeQualified && !serviceIntentWord))) {
      return {
        intentType: 'store',
        businessModelLabel: 'Product Store / Showroom',
        isProductQuery: true,
        matchedProduct: { ...prod, subvectors: getLocalizedStoreSubs(prod, cc) }
      };
    }
  }

  if (EXPLICIT_HEALTHCARE_RE.test(lower)) {
    return { intentType: 'healthcare', businessModelLabel: 'Healthcare & Medical', isProductQuery: false, matchedProduct: null };
  }
  if (EXPLICIT_SERVICE_RE.test(lower)) {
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
