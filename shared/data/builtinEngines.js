/**
 * shared/data/builtinEngines.js
 * Shared registry of built-in sovereign discovery engines and hardware tiers.
 */

export const ALL_BUILTIN_ENGINES = [
  { id: 'google-places', number: 'Engine 01', name: 'Global Geospatial & Satellite Mapping Core', category: 'Maps & Geospatial', shortDesc: 'Divides cities, mandals, counties & LGAs into micro-zones.', coverage: '5 Sovereign Core Markets' },
  { id: 'google-local-finder', number: 'Engine 02', name: 'High-Intent Local Search & Business Registry', category: 'Maps & Geospatial', shortDesc: 'Extracts top-ranking local businesses, phone lines & hours.', coverage: '5 Sovereign Core Markets' },
  { id: 'bing-places', number: 'Engine 03', name: 'Enterprise Commercial Directory & Map Index', category: 'Maps & Geospatial', shortDesc: 'Discovers verified commercial listings & alternate lines.', coverage: '5 Sovereign Core Markets' },
  { id: 'openstreetmap', number: 'Engine 04', name: 'Open Geospatial Node & POI Lattice', category: 'Maps & Geospatial', shortDesc: 'Direct Overpass QL geo-queries for retail & commercial storefronts.', coverage: 'Global Open-Data Grid' },
  { id: 'justdial', number: 'Engine 05', name: 'Pan-India Local Commercial Index', category: 'National Directories', shortDesc: 'Verified mobile numbers, category trees & pincode listings.', coverage: 'India (IN)' },
  { id: 'indiamart', number: 'Engine 06', name: 'B2B Industrial & Wholesale Trade Network', category: 'B2B & Industrial', shortDesc: 'Manufacturers, wholesale exporters & trade distributors.', coverage: 'India (B2B)' },
  { id: 'yelp', number: 'Engine 07', name: 'North American Commercial Business Exchange', category: 'National Directories', shortDesc: 'Verified retail, contractors & commercial services.', coverage: 'US, GB, AU' },
  { id: 'yellowpages-global', number: 'Engine 08', name: 'Global Regional Commercial Directory Core', category: 'National Directories', shortDesc: 'Commercial directories across US, GB, AU & AE.', coverage: 'US, GB, AU, AE' },
  { id: 'cylex', number: 'Engine 09', name: 'International Commercial Registry', category: 'National Directories', shortDesc: 'Structured directory coverage across UK, US & Australia.', coverage: 'GB, US, AU' },
  { id: 'freeindex-uk', number: 'Engine 10', name: 'UK Independent Trade & Service Registry', category: 'National Directories', shortDesc: 'UK trade contractors & independent local businesses.', coverage: 'United Kingdom (GB)' },
  { id: 'tripadvisor', number: 'Engine 11', name: 'Global Hospitality & Tourism Directory', category: 'Hospitality & Leisure', shortDesc: 'Hospitality venues, resorts & tour operators.', coverage: '5 Sovereign Core Markets' },
  { id: 'trustpilot', number: 'Engine 12', name: 'Verified Customer Reputation & Trust Index', category: 'Reputation & Trust', shortDesc: 'Verified business domains & customer care lines.', coverage: '5 Sovereign Core Markets' },
  { id: 'web-discovery', number: 'Engine 13', name: 'Public Web Deep Discovery Engine', category: 'Web Discovery', shortDesc: 'Unlisted local storefronts & chamber rosters.', coverage: '5 Sovereign Core Markets' },
  { id: 'web-contact', number: 'Engine 14', name: 'Autonomous Corporate Website Contact Scout', category: 'Deep Crawling', shortDesc: 'Extracts emails, direct WhatsApp links & socials.', coverage: '5 Sovereign Core Markets' },
  { id: 'social-dork-intl', number: 'Engine 15', name: 'Public Social Registry & Business Profile Scout', category: 'Social Discovery', shortDesc: 'Corporate Facebook, Instagram & LinkedIn links.', coverage: '5 Sovereign Core Markets' },
  { id: 'wikidata-businesses', number: 'Engine 16', name: 'Open Knowledge Graph & Entity Registry', category: 'Knowledge Graph', shortDesc: 'Structured SPARQL entities & registered brands.', coverage: 'Global Open Data' },
  { id: 'brave-dork', number: 'Engine 17', name: 'Privacy-Preserving Public Web Index', category: 'Web Discovery', shortDesc: 'Independent search discovery without ad bias.', coverage: '5 Sovereign Core Markets' },
  { id: 'dedupe_excel', number: 'Engine 18', name: 'Smart Deduplication & Telecom Validator Matrix', category: 'Data Quality & Export', shortDesc: 'Fuzzy dedupe, mobile vs landline tags & CSV/vCard export.', coverage: 'Universal System Core' }
];

export const THREE_BUILTIN_ENGINES = ALL_BUILTIN_ENGINES.slice(0, 3);

export const DEVICE_REQUIREMENTS = [
  { tier: 'eco', badge: 'MINIMUM', ram: '4 GB RAM', cpu: '2–4 CPU Cores', parallelZones: 3, speed: '~55–85 leads/min', note: 'Eco Local RAM Mode · Smooth on everyday laptops & Chromebooks.' },
  { tier: 'turbo', badge: 'RECOMMENDED', ram: '8 GB RAM', cpu: '4–8 CPU Cores', parallelZones: 5, speed: '~120–170 leads/min', note: 'Turbo Hardware Mode · Ideal for agencies & fast city sweeps.' },
  { tier: 'ultra', badge: 'ULTRA SWARM', ram: '16 GB+ RAM', cpu: '8+ CPU Cores', parallelZones: 8, speed: '~240–320+ leads/min', note: 'Blazing Swarm Mode · Runs 8 zones simultaneously in your hardware RAM.' }
];
