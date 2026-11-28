'use strict';

/**
 * taxonomy/commodities.js
 * Specific Pan-India & Global Commodity Trade Entities (APMC, Mandis, Exporters).
 */

const COMMODITY_ENTITIES = [
  {
    key: 'turmeric',
    label: 'Turmeric (Haldi / Pasupu)',
    sectorCode: '11',
    patterns: [/\b(turmeric|termaric|turmaric|tumeric|haldi|pasupu|curcuma|curcumin)\b/i],
    strictFilterRe: /\b(turmeric|termaric|turmaric|tumeric|haldi|pasupu|curcuma|curcumin|spices?|masala)\b/i,
    rejectRe: /\b(rice\s*mill|flour\s*mill|saw\s*mill|paddy|wheat|onion|vegetable\s*(?:market|shop|wholesal)|fruits?\s*(?:market|shop|wholesal)|dry\s*fruits?|kaju|cashew|building\s*material|cement|hardware|steel|tmt|sanitary|supermarket|grocery|hypermarket|footwear|apparel|clothing|book\s*store|computer|laptop|mobile|shoe|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Turmeric Wholesalers & Commission Agents',
      'Turmeric Merchants & Mandi Traders',
      'Turmeric Processing & Polishing Units',
      'Turmeric Cold Storage & APMC Traders',
      'Spices & Turmeric Exporters',
      'Haldi Commission Agents & Mandi Dalal',
      'Turmeric Grinding & Powder Processing Mills'
    ]
  },
  {
    key: 'chilli',
    label: 'Chilli & Spices (Guntur Mirchi)',
    sectorCode: '11',
    patterns: [/\b(chilli|chillies|mirchi|red\s*chilli|guntur\s*mirchi|paprika|chile)\b/i],
    strictFilterRe: /\b(chilli|chillies|mirchi|red\s*chilli|guntur\s*mirchi|paprika|spices?|masala)\b/i,
    rejectRe: /\b(rice\s*mill|flour\s*mill|saw\s*mill|paddy|wheat|onion|vegetable\s*(?:market|shop)|cotton|steel|cement|building\s*material|hardware|supermarket|grocery|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Red Chilli Merchants & Commission Agents',
      'Chilli Cold Storage & Exporters',
      'Spices & Chilli Powder Processing Mills',
      'APMC Yard Chilli Commission Agents',
      'Stemless & Teja Chilli Wholesalers'
    ]
  },
  {
    key: 'cotton',
    label: 'Cotton & Ginning',
    sectorCode: '11',
    patterns: [/\b(cotton|ginning|pressing|kapas|spinning\s*mill|yarn)\b/i],
    strictFilterRe: /\b(cotton|ginning|pressing|kapas|spinning|yarn|textile\s*mill)\b/i,
    rejectRe: /\b(rice\s*mill|flour\s*mill|spice|turmeric|chilli|vegetable|fruit|steel|cement|building\s*material|hardware|supermarket|grocery|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Cotton Ginning & Pressing Mills',
      'Raw Cotton Bales & Seed Merchants',
      'Spinning Mills & Yarn Traders',
      'Cotton Commission Agents & APMC Yards'
    ]
  },
  {
    key: 'steel',
    label: 'TMT Steel & Metals',
    sectorCode: '31-33',
    patterns: [/\b(steel|tmt|rebar|rolling\s*mill|iron\s*traders?|pipes\s*and\s*tubes)\b/i],
    strictFilterRe: /\b(steel|tmt|rebar|rolling\s*mill|iron|metal|pipes?|tubes?)\b/i,
    rejectRe: /\b(rice\s*mill|flour\s*mill|spice|turmeric|chilli|cotton|vegetable|fruit|grain|supermarket|grocery|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'TMT Steel Bars Wholesalers & Distributors',
      'Steel Rolling Mills & Manufacturers',
      'Iron & Steel Traders & Stockists',
      'Structural Steel & GI Pipe Suppliers'
    ]
  },
  {
    key: 'rice',
    label: 'Rice & Grains',
    sectorCode: '11',
    patterns: [/\b(rice|paddy|basmati|rice\s*mill|paddy\s*mandi)\b/i],
    strictFilterRe: /\b(rice|paddy|basmati|grain|food\s*grain)\b/i,
    rejectRe: /\b(cotton|steel|iron|cement|building\s*material|hardware|timber|saw\s*mill|turmeric|chilli|vegetable|fruits?|supermarket|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Modern Rice Mills & Processing Plants',
      'Basmati Rice Merchants & Exporters',
      'Paddy Commission Agents & Mandis',
      'Rice Wholesalers & Food Grain Stockists'
    ]
  },
  {
    key: 'tobacco',
    label: 'Tobacco & By-Products',
    sectorCode: '11',
    patterns: [/\b(tobacco|flue\s*cured|virginia\s*tobacco|bidi|beedi)\b/i],
    strictFilterRe: /\b(tobacco|flue\s*cured|virginia|leaf\s*processing)\b/i,
    rejectRe: /\b(rice\s*mill|flour\s*mill|steel|cotton|vegetable|fruits?|grocery|supermarket|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Tobacco Leaf Merchants & Exporters',
      'Tobacco Processing & Redrying Units',
      'Tobacco Commission Agents & Board Yards'
    ]
  },
  {
    key: 'granite',
    label: 'Granite, Marble & Stones',
    sectorCode: '21',
    patterns: [/\b(granite|marble|slab|stone|tiles|quartz)\b/i],
    strictFilterRe: /\b(granite|marble|slab|stone|tiles?|quartz)\b/i,
    rejectRe: /\b(rice\s*mill|flour\s*mill|spice|cotton|grain|vegetable|fruits?|grocery|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Granite Processing Units & Polishing Plants',
      'Marble & Granite Showrooms & Stockists',
      'Natural Stone & Quartz Slab Exporters'
    ]
  },
  {
    key: 'spices',
    label: 'Spices & Condiments',
    sectorCode: '11',
    patterns: [/\b(spices?|masala|condiments?|cardamom|pepper|coriander|cumin|clove|cinnamon)\b/i],
    strictFilterRe: /\b(spices?|masala|condiments?|cardamom|pepper|coriander|cumin|clove|cinnamon|turmeric|chilli)\b/i,
    rejectRe: /\b(rice\s*mill|flour\s*mill|saw\s*mill|steel|cement|building\s*material|hardware|sanitary|supermarket|grocery|vegetable|fruit|onion|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Spices Wholesalers & Mandi Traders',
      'Spices Powder Processing & Grinding Mills',
      'Whole Spices Exporters & Stockists',
      'APMC Yard Spices Commission Agents'
    ]
  },
  {
    key: 'pulses',
    label: 'Pulses & Dal Mills',
    sectorCode: '11',
    patterns: [/\b(pulses?|dal\b|dhal\b|toor\s*dal|moong\s*dal|chana\s*dal|urad\s*dal|dal\s*mill|grain\s*merchant)\b/i],
    strictFilterRe: /\b(pulses?|dal\b|dhal\b|toor|moong|chana|urad|gram|grain)\b/i,
    rejectRe: /\b(steel|cement|building\s*material|hardware|cotton|tobacco|turmeric|chilli|vegetable|fruit|supermarket|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Dal Mills & Pulses Processing Plants',
      'Food Grains & Pulses Wholesalers',
      'APMC Mandi Dal Commission Agents',
      'Lentils & Grain Merchants'
    ]
  },
  {
    key: 'oilseeds',
    label: 'Edible Oil & Oil Mills',
    sectorCode: '11',
    patterns: [/\b(oil\s*mill|edible\s*oil|groundnut|peanut|mustard\s*oil|sesame|sunflower\s*oil|til\s*oil)\b/i],
    strictFilterRe: /\b(oil\s*mill|edible\s*oil|groundnut|peanut|mustard|sesame|sunflower|oil\s*expeller)\b/i,
    rejectRe: /\b(steel|cement|building\s*material|hardware|cotton|tobacco|supermarket|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Edible Oil Mills & Processing Units',
      'Oil Seeds & Groundnut Commission Agents',
      'Mustard & Sesame Oil Wholesalers',
      'APMC Oil Seeds Mandi Traders'
    ]
  },
  {
    key: 'timber',
    label: 'Timber & Saw Mills',
    sectorCode: '11',
    patterns: [/\b(timber|saw\s*mill|wood\s*depot|plywood|teak\s*wood|lumber)\b/i],
    strictFilterRe: /\b(timber|saw\s*mill|wood\s*depot|plywood|teak|lumber)\b/i,
    rejectRe: /\b(rice\s*mill|flour\s*mill|spice|grain|vegetable|fruit|supermarket|grocery|hospital|clinic|doctor|dentist|salon)\b/i,
    subvectors: [
      'Timber Merchants & Saw Mills',
      'Plywood & Wood Depot Stockists',
      'Teak & Hardwood Exporters',
      'Timber Commission Agents & Processing Units'
    ]
  }
];

function resolveCommodity(text) {
  const q = String(text || '').toLowerCase();
  for (const c of COMMODITY_ENTITIES) {
    for (const pat of c.patterns) {
      if (pat.test(q)) {
        return c;
      }
    }
  }
  return null;
}

module.exports = {
  COMMODITY_ENTITIES,
  resolveCommodity
};
