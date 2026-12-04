'use strict';

/**
 * server/src/engines/osmPoi/index.js
 * Zero-Cost Multi-Mirror OSM Commercial POI Harvester across Sovereign Countries.
 * Coalesces concurrent zone requests, enforces concurrency semaphore + 10-min cache,
 * and fails over seamlessly between QLever SPARQL and Overpass QL mirrors.
 */

const { normalizeLead } = require('../contract');
const { parsePhoneDetails } = require('../phoneUtils');
const { osmSemaphore } = require('../../services/concurrency');

const { geoConfig, geoUserAgent } = require('../../geo/geoFetch');

const OSM_CACHE = new Map();
const IN_FLIGHT_OSM = new Map();
const OSM_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;

let _qleverFailures = 0;
let _qleverCooldownUntil = 0;
let _overpassMirrorIdx = 0;

const SPECIALIZED_NON_K12_SCHOOL_RE = /\b(business|driving|culinary|acting|music|dance|art|flight|aviation|language|swim\w*|martial|karate|coding|law|medical|nursing|fashion|film|hotel\s*management)\s*(?:schools?|academ\w*|institutes?)\b/i;

const OSM_TAG_GROUPS = [
  { re: /electric\s*vehicle\s*charg|\bev\s*charg|charging\s*station|supercharger/i, clauses: [{ key: 'amenity', tags: ['"charging_station"'] }] },
  { re: /xerox|photocop|copy\s*shop|print(?:ing)?\s*(?:shop|press|cent)|dtp/i, clauses: [{ key: 'shop', tags: ['"copyshop"'] }] },
  { re: /self[\s_-]*stor|storage\s*(?:unit|locker)|mini[\s_-]*storage/i, clauses: [{ key: 'amenity', tags: ['"storage_rental"'] }] },
  { re: /locksmith/i, clauses: [{ key: 'craft', tags: ['"locksmith"'] }] },
  { re: /rent[\s-]*a[\s-]*car|car\s*rental/i, clauses: [{ key: 'amenity', tags: ['"car_rental"'] }] },
  { re: /tattoo|piercing/i, clauses: [{ key: 'shop', tags: ['"tattoo"'] }] },
  { re: /funeral|undertaker|cremat/i, clauses: [{ key: 'shop', tags: ['"funeral_directors"'] }] },
  { re: /bottle\s*shop|off[\s-]*licen|liquor|wine\s*shop/i, clauses: [{ key: 'shop', tags: ['"alcohol"', '"beverages"', '"wine"'] }] },
  { re: /cannabis\s*dispensar|marijuana\s*dispensar|weed\s*dispensar/i, clauses: [{ key: 'shop', tags: ['"cannabis"'] }] },
  { re: /plumb|pipe|sanit|bath|drain|borewell|water\s*tank|geyser|sewer|plombier|klempner|gas\s*safe/i, serviceClauses: [{ key: 'craft', tags: ['"plumber"', '"hvac"', '"heating_engineer"'] }], storeClauses: [{ key: 'shop', tags: ['"bathroom_furnishing"', '"hardware"', '"trade"', '"doityourself"'] }] },
  { re: /computer|laptop|desktop|\bpc\b|printer|workstation|server|it\s*(?:store|shop|hardware)/i, serviceClauses: [{ key: 'craft', tags: ['"electronics_repair"'] }, { key: 'office', tags: ['"it"'] }], storeClauses: [{ key: 'shop', tags: ['"computer"'] }] },
  { re: /mobile|smartphone|iphone|cell\s*phone|tablet/i, serviceClauses: [{ key: 'craft', tags: ['"electronics_repair"'] }], storeClauses: [{ key: 'shop', tags: ['"mobile_phone"'] }] },
  { re: /electr(?:ic|ician|ical)|spark(?:y|ies)|wiring|inverter|switchgear|switchboard|elektro|led\s*light|cable|chandelier/i, serviceClauses: [{ key: 'craft', tags: ['"electrician"', '"electronics_repair"'] }], storeClauses: [{ key: 'shop', tags: ['"electrical"', '"lighting"'] }] },
  { re: /television|\btv\b|appliance|refrigerator|washing\s*machine|microwave|water\s*purifier|\bro\b\s*repair|consumer\s*electronics|electronics/i, serviceClauses: [{ key: 'craft', tags: ['"electronics_repair"'] }], storeClauses: [{ key: 'shop', tags: ['"electronics"', '"appliance"', '"hifi"'] }] },
  { re: /paint|coating|waterproof|wall\s*putt|primer|distemper|enamel|asian\s*paint|berger|nerolac|dulux/i, serviceClauses: [{ key: 'craft', tags: ['"painter"'] }, { key: 'shop', tags: ['"paint"', '"hardware"', '"doityourself"'] }], storeClauses: [{ key: 'shop', tags: ['"paint"', '"hardware"', '"doityourself"', '"trade"'] }] },
  { re: /hvac|\bac\s*(?:repair|service|install|maint|duct|unit)|air\s*cond|aircon|cooling|heating|chiller|duct|solar|roof|carpent|chippie|joiner|carpet\s*fitter|flooring|glazier|double\s*glaz|scaffold|concret|paving|pool\s*fenc|mason|weld|contractor|builder|tradie|renovation|fit[\s-]*out|loft\s*conver|shed|handwerk|couvreur|dachdecker/i, serviceClauses: [{ key: 'craft', tags: ['"hvac"', '"roofer"', '"carpenter"', '"painter"', '"builder"', '"metal_construction"', '"welder"', '"tiler"', '"floorer"', '"glaziery"', '"scaffolder"'] }, { key: 'office', tags: ['"construction_company"', '"architect"'] }], storeClauses: [{ key: 'shop', tags: ['"doityourself"', '"hardware"', '"paint"', '"tiles"', '"glaziery"'] }] },
  { re: /ayurved|homeopath|siddha|unani|naturopath|panchakarma|herbal\s*clinic/i, clauses: [{ key: 'amenity', tags: ['"clinic"', '"doctors"', '"pharmacy"'] }, { key: 'healthcare', tags: ['"alternative"', '"ayurveda"', '"homeopathy"'] }] },
  { re: /interior\s*design|architect|civil\s*engineer|vastu|landscape\s*design/i, clauses: [{ key: 'office', tags: ['"architect"', '"company"'] }] },
  { re: /\bdj\b|disc\s*jockey|sound\s*system|pa\s*system|audio\s*rental|lighting\s*rental|music\s*instrument/i, clauses: [{ key: 'shop', tags: ['"musical_instrument"', '"hifi"'] }, { key: 'office', tags: ['"company"'] }] },
  { re: /insurance|lic\b|mediclaim|health\s*insurance/i, clauses: [{ key: 'office', tags: ['"insurance"'] }] },
  { re: /\bbank(?:s|ing)?\b|\bnbfc\b|credit\s*union|microfinance/i, clauses: [{ key: 'amenity', tags: ['"bank"'] }, { key: 'office', tags: ['"financial"'] }] },
  { re: /rice\s*mill|flour\s*mill|dal\s*mill|oil\s*mill|grain\s*mill|turmeric|chilli|mirchi|spice|mandi|fertilizer|seed\s*store|pesticide|tractor|agri/i, clauses: [{ key: 'shop', tags: ['"agrarian"', '"farm"', '"spices"'] }, { key: 'man_made', tags: ['"works"'] }] },
  { re: /invest|venture|capital|equity|fund|angel|seed|wealth|private\s*equity|asset\s*management|gold\s*loan/i, clauses: [{ key: 'office', tags: ['"financial"', '"financial_advisor"', '"investment"', '"company"'] }] },
  { re: /dental|dentist|orthodont|endodont|teeth|implant|zahnarzt|dentiste/i, clauses: [{ key: 'amenity', tags: ['"dentist"', '"clinic"'] }] },
  { re: /diagnostic|patholog|radiology|mri\b|ct\s*scan|blood\s*bank|scan\s*cent/i, clauses: [{ key: 'healthcare', tags: ['"laboratory"'] }, { key: 'amenity', tags: ['"clinic"'] }] },
  { re: /pharmac|chemist|medical\s*store|drugstore|apothek|medicine|surgical/i, clauses: [{ key: 'amenity', tags: ['"pharmacy"', '"chemist"'] }] },
  { re: /veterinar|\bvet\b|pet\s*clinic|pet\s*hospital|animal\s*hospital|doggy\s*daycare|pet\s*board/i, clauses: [{ key: 'amenity', tags: ['"veterinary"'] }] },
  { re: /pet\s*(?:shop|store|food|suppl)|aquarium|animalerie|zoohandlung/i, clauses: [{ key: 'shop', tags: ['"pet"'] }] },
  { re: /hospital|medical|clinic|health|urgent\s*care|private\s*gp|bulk\s*bill|podiatr|chiropod|cardiac|ortho|maternity|\beye\s*(?:hospital|clinic)|ophthalm|oncology|neuro|\bent\b|gastro|urology|trauma|pediatr|physio|chiropract|krankenhaus|klinik|h[oô]pital/i, clauses: [{ key: 'amenity', tags: ['"hospital"', '"clinic"', '"doctors"'] }] },
  { re: /optician|optometr|optical|opticals|eyewear|spectacle|sunglass|optiker|opticien/i, clauses: [{ key: 'shop', tags: ['"optician"'] }] },
  { re: /preschool|kindergarten|play\s*school|nursery|montessori/i, clauses: [{ key: 'amenity', tags: ['"kindergarten"'] }] },
  { re: /driving\s*(?:school|instructor)/i, clauses: [{ key: 'amenity', tags: ['"driving_school"'] }] },
  { re: /college|universit|polytechnic|tafe|hochschul|universit[eé]/i, clauses: [{ key: 'amenity', tags: ['"college"', '"university"'] }] },
  { re: /school|schule|[eé]cole|gymnasium|lyc[eé]e/i, clauses: [{ key: 'amenity', tags: ['"school"'] }] },
  { re: /hotel|resort|lodge|inn\b|hostel|motel|hospitality|homestay|chalet|aparthotel|bed\s*(?:and|&)\s*breakfast|\bb&b\b|\bpg\b/i, clauses: [{ key: 'tourism', tags: ['"hotel"', '"guest_house"', '"motel"', '"hostel"', '"apartment"', '"chalet"', '"camp_site"', '"caravan_site"', '"alpine_hut"'] }, { key: 'leisure', tags: ['"resort"'] }] },
  { re: /cater|tiffin|cloud\s*kitchen/i, clauses: [{ key: 'craft', tags: ['"caterer"'] }, { key: 'amenity', tags: ['"fast_food"', '"restaurant"'] }] },
  { re: /bakery|bakeries|cake|pastry|patisserie|boulangerie|b[aä]ckerei|konditorei|confectionery|sweet/i, clauses: [{ key: 'shop', tags: ['"bakery"', '"confectionery"', '"pastry"'] }] },
  { re: /restaurant|cafe|food\s*truck|fish\s*(?:and|&)\s*chip|biryani|dhaba/i, clauses: [{ key: 'amenity', tags: ['"restaurant"', '"cafe"', '"fast_food"'] }] },
  { re: /salon|spa|beauty|barber|hairdresser|nail|bridal|makeup|med\s*spa|friseur|coiffeur/i, clauses: [{ key: 'shop', tags: ['"hairdresser"', '"beauty"', '"cosmetics"'] }] },
  { re: /two[\s-]*wheeler\s*mechanic|motorcycle\s*(?:repair|mechanic)|bike\s*(?:mechanic|repair)|scooter\s*repair/i, clauses: [{ key: 'craft', tags: ['"motorcycle_repair"'] }, { key: 'shop', tags: ['"motorcycle_repair"', '"motorcycle"'] }] },
  { re: /bike\s*(?:shop|store|showroom)|motorcycle|two\s*wheeler|scooter|bicycle|fahrrad/i, clauses: [{ key: 'shop', tags: ['"motorcycle"', '"bicycle"'] }] },
  { re: /tyre|tire|car\s*part|spare\s*part|auto\s*part/i, clauses: [{ key: 'shop', tags: ['"tyres"', '"car_parts"'] }] },
  { re: /caravan|\brv\b|car\s*(?:dealer|showroom)|auto\s*dealer/i, clauses: [{ key: 'shop', tags: ['"car"', '"caravan"'] }] },
  { re: /auto|car|garage|mechanic|smash\s*repair|panel\s*beater|body\s*shop|car\s*wash|oil\s*change|lube|\bmot\b|towing/i, serviceClauses: [{ key: 'shop', tags: ['"car_repair"'] }], storeClauses: [{ key: 'shop', tags: ['"car"', '"tyres"', '"car_parts"'] }] },
  { re: /gym|fitness|yoga|pilates|crossfit|sport/i, clauses: [{ key: 'leisure', tags: ['"fitness_centre"', '"sports_centre"'] }] },
  { re: /florist|flower|bouquet|blumen|fleuriste/i, clauses: [{ key: 'shop', tags: ['"florist"'] }] },
  { re: /book\s*(?:store|shop)|bookstore|bookshop|stationery|buchhandlung|librairie/i, clauses: [{ key: 'shop', tags: ['"books"', '"stationery"'] }] },
  { re: /jewel|gold|diamond|silver|bangle|juwelier|bijouterie/i, clauses: [{ key: 'shop', tags: ['"jewelry"', '"watches"'] }] },
  { re: /perfume|oud\b|fragrance|attar/i, clauses: [{ key: 'shop', tags: ['"perfumery"'] }] },
  { re: /clothing|clothes|apparel|saree|garment|fashion|boutique|shoe|footwear|sneaker|abaya/i, clauses: [{ key: 'shop', tags: ['"clothes"', '"boutique"', '"shoes"'] }] },
  { re: /furniture|modular\s*kitchen|kitchen\s*(?:cabinet|furniture|showroom)|sofa|mattress|wardrobe|curtain|carpet|decor|m[oö]bel|meubles/i, clauses: [{ key: 'shop', tags: ['"furniture"', '"kitchen"', '"bed"', '"interior_decoration"', '"carpet"'] }] },
  { re: /hardware|plywood|timber|cement|steel|marble|granite|tile/i, clauses: [{ key: 'shop', tags: ['"hardware"', '"doityourself"', '"tiles"'] }] },
  { re: /supermarket|hypermarket|kirana|grocery|provision|dairy|dairies|milk\s*bar|baqala|corner\s*shop|shopping\s*mall|mall\b|department\s*store/i, clauses: [{ key: 'shop', tags: ['"supermarket"', '"convenience"', '"department_store"', '"mall"'] }] },
  { re: /^(?:retail|retail\s*stores?|stores?|shops?|showrooms?|retailers?)$/i, clauses: [{ key: 'shop', tags: ['"supermarket"', '"department_store"', '"mall"', '"electronics"', '"clothes"', '"furniture"', '"hardware"'] }] },
  { re: /manufactur|factory|factories|industrial|wholesal|distribut|trader|packaging|cold\s*stor/i, clauses: [{ key: 'shop', tags: ['"wholesale"', '"trade"'] }, { key: 'craft', tags: ['"metal_construction"'] }, { key: 'office', tags: ['"company"'] }] },
  { re: /lawyer|legal|attorney|advocate|solicitor|conveyanc|bail\s*bond|notary|avocat|rechtsanw/i, clauses: [{ key: 'office', tags: ['"lawyer"', '"notary"'] }] },
  { re: /accountant|\btax\b|\btaxes\b|tax\s*(?:advisor|consult|prep|firm)|\bcpa\b|financial|\bca\s*firms?|audit|steuerberater|expert[\s-]comptable/i, clauses: [{ key: 'office', tags: ['"accountant"', '"tax_advisor"'] }] },
  { re: /real[\s_]*estate|realtor|property|estate\s*agent|strata|body\s*corporate|immobilien/i, clauses: [{ key: 'office', tags: ['"estate_agent"'] }] },
  { re: /software|it\s*compan|it\s*service|digital\s*marketing|web\s*design|saas|cloud/i, clauses: [{ key: 'office', tags: ['"it"'] }] },
  { re: /logistics|packers|movers|removal|freight|cargo|courier|junk|dumpster|skip/i, clauses: [{ key: 'office', tags: ['"logistics"'] }] },
  { re: /typing\s*cent|amer|tasheel|golden\s*visa|pro\s*service|company\s*(?:formation|setup)|freezone|clean|pest|maid|arborist|chimney|ndis|pressure\s*wash/i, clauses: [{ key: 'office', tags: ['"company"'] }] },
  { re: /travel|tour\s*(?:operator|agenc|guide|desk|planner)|holiday\s*(?:planner|package)|vacation|sightseeing|excursion|pilgrimage|honeymoon|visa\s*consult|desert\s*safari|yacht|charter|tourism/i, clauses: [{ key: 'office', tags: ['"travel_agent"', '"guide"'] }, { key: 'shop', tags: ['"travel_agency"'] }, { key: 'tourism', tags: ['"attraction"', '"information"'] }] },
  { re: /\b(?:cab|taxi|chauffeur|tempo\s*traveller|coach\s*hire|bus\s*charter|airport\s*transfer|shuttle|ferry|boat\s*rental)\b/i, clauses: [{ key: 'amenity', tags: ['"taxi"', '"car_rental"', '"bus_station"', '"boat_rental"', '"ferry_terminal"'] }, { key: 'office', tags: ['"travel_agent"', '"logistics"'] }] },
  { re: /photograph|photo\s*studio|videograph/i, clauses: [{ key: 'craft', tags: ['"photographer"'] }, { key: 'shop', tags: ['"photo"'] }] },
  { re: /banquet|function\s*hall|marriage\s*hall|mandap|convention|reception\s*hall|wedding\s*venue|events?|wedding\s*planner/i, clauses: [{ key: 'amenity', tags: ['"events_venue"', '"conference_centre"'] }] },
  { re: /tent[\s_]*house|tent\s*wal|marquee|party\s*(?:tent\s*)?rental|shamiyana|shamiana/i, clauses: [{ key: 'shop', tags: ['"party"'] }] }
];

function resolveOsmTagFilter(category, intentType = null) {
  const clean = String(category || '').toLowerCase();
  const effectiveIntent = intentType || (
    /\b(stores?|shops?|showrooms?|outlets?|dealers?|marts?|retail\w*|boutiques?)\b/i.test(clean) &&
    !/\b(repair\w*|services?|maintenance|install\w*|clean\w*|contractor\w*|technician\w*)\b/i.test(clean)
      ? 'store'
      : 'service'
  );
  if (/\b(coaching|tuition|tutorial|exam\s*prep|test\s*prep)\b/i.test(clean)) {
    return [{ key: 'office', tags: ['"educational_institution"'] }, { key: 'amenity', tags: ['"prep_school"', '"training"'] }];
  }
  if (SPECIALIZED_NON_K12_SCHOOL_RE.test(clean)) {
    return /\b(business|law|medical|nursing|engineering|hotel\s*management)\b/i.test(clean)
      ? [{ key: 'amenity', tags: ['"college"', '"university"'] }]
      : [];
  }
  for (const grp of OSM_TAG_GROUPS) {
    if (grp.re.test(clean)) {
      if (grp.serviceClauses || grp.storeClauses) {
        return effectiveIntent === 'store'
          ? (grp.storeClauses || grp.serviceClauses)
          : (grp.serviceClauses || grp.storeClauses);
      }
      return grp.clauses;
    }
  }
  return [];
}

function parseWktPoint(wkt) {
  const s = String(wkt || '');
  const m = s.match(/POINT\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/i);
  if (m) return { lng: Number(m[1]), lat: Number(m[2]) };
  const p = s.match(/([-\d.]+)\s+([-\d.]+)/);
  return p && Number.isFinite(Number(p[2])) && Number.isFinite(Number(p[1])) ? { lng: Number(p[1]), lat: Number(p[2]) } : null;
}

function pruneCache() {
  const now = Date.now();
  for (const [k, v] of OSM_CACHE.entries()) {
    if (now > v.expiresAt) OSM_CACHE.delete(k);
  }
  while (OSM_CACHE.size > MAX_CACHE_ENTRIES) {
    const oldestKey = OSM_CACHE.keys().next().value;
    if (!oldestKey) break;
    OSM_CACHE.delete(oldestKey);
  }
}

function shapeOsmRow({ name, lat, lng, rawPhoneField, street, website, email, instagram, facebook, tagVal, osmPhoto, city, country, zoneName, category }) {
  const rawPhone = String(rawPhoneField || '').split(/[;,]/)[0].trim();
  const phoneInfo = parsePhoneDetails(rawPhone, country);
  return normalizeLead({
    name,
    phone: phoneInfo.primary || rawPhone,
    mobilePhone: phoneInfo.mobile,
    landlinePhone: phoneInfo.landline,
    isMobile: phoneInfo.isMobile,
    isLandline: phoneInfo.isLandline,
    whatsappAvailable: Boolean(phoneInfo.whatsappLink),
    whatsappLink: phoneInfo.whatsappLink,
    email: String(email || '').trim().toLowerCase(),
    emails: email ? [String(email).trim().toLowerCase()] : [],
    website: String(website || '').trim(),
    instagram: String(instagram || '').trim(),
    facebook: String(facebook || '').trim(),
    photo: osmPhoto,
    photos: osmPhoto ? [osmPhoto] : [],
    address: street ? `${street}, ${city}` : `${zoneName || city}, ${city}`,
    locality: zoneName || city,
    city,
    country,
    lat,
    lng,
    category: String(tagVal || '').replace(/_/g, ' ').trim(),
    matchedSubcategory: String(category || '').trim(),
    source: 'openstreetmap_poi',
    verified: Boolean(phoneInfo.primary || website)
  }, 'openstreetmap_poi');
}

async function fetchQleverRows(clauses, box, signal) {
  const { minLat: s, minLng: w, maxLat: n, maxLng: e } = box;
  const unionBlock = clauses.map((c) => `{ ?osm osmkey:${c.key} ?tagVal . VALUES ?tagVal { ${c.tags.join(' ')} } }`).join(' UNION ');
  const sparql = `PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT DISTINCT ?name ?tagVal ?phone ?cphone ?cmobile ?website ?cwebsite ?email ?cemail ?ig ?fb ?street ?image ?wikimedia ?geom WHERE {
  ${unionBlock}
  ?osm osmkey:name ?name .
  ?osm geo:hasGeometry/geo:asWKT ?geom .
  BIND(geof:latitude(?geom) AS ?lat)
  BIND(geof:longitude(?geom) AS ?lon)
  FILTER(?lat >= ${s} && ?lat <= ${n} && ?lon >= ${w} && ?lon <= ${e})
  OPTIONAL { ?osm osmkey:phone ?phone . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:phone> ?cphone . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:mobile> ?cmobile . }
  OPTIONAL { ?osm osmkey:website ?website . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:website> ?cwebsite . }
  OPTIONAL { ?osm osmkey:email ?email . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:email> ?cemail . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:instagram> ?ig . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:facebook> ?fb . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:addr:street> ?street . }
  OPTIONAL { ?osm osmkey:image ?image . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:wikimedia_commons> ?wikimedia . }
} LIMIT 800`;

  const rawQleverEnv = String(process.env.QLEVER_URL || '').trim();
  const qleverExplicitOff = /^(off|none|disabled|false|0)$/i.test(rawQleverEnv);
  const localOnly = process.env.GEO_LOCAL_ONLY === '1' || process.env.GEO_EXTERNAL_DISABLED === '1';
  const qleverUrl = geoConfig().qlever || (!qleverExplicitOff && !localOnly ? 'https://qlever.cs.uni-freiburg.de/api/osm-planet' : '');
  if (!qleverUrl) throw new Error('QLever disabled (QLEVER_URL=off)');
  const timeoutSig = AbortSignal.timeout(8000);
  const res = await fetch(qleverUrl + '?query=' + encodeURIComponent(sparql), {
    headers: { Accept: 'application/sparql-results+json', 'User-Agent': geoUserAgent() },
    signal: signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig
  });
  if (!res.ok) throw new Error(`QLever HTTP ${res.status}`);
  const json = await res.json();
  return (json?.results?.bindings || []).map((row) => {
    const pt = parseWktPoint(row.geom?.value);
    let osmPhoto = String(row.image?.value || '').trim();
    const wikimedia = String(row.wikimedia?.value || '').trim();
    if (!osmPhoto && wikimedia) {
      const cleanWiki = wikimedia.replace(/^File:/i, '').trim();
      if (cleanWiki) osmPhoto = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(cleanWiki)}`;
    }
    return {
      name: String(row.name?.value || '').trim(),
      pt,
      rawPhoneField: row.cmobile?.value || row.phone?.value || row.cphone?.value || '',
      street: row.street?.value || '',
      website: row.website?.value || row.cwebsite?.value || '',
      email: row.email?.value || row.cemail?.value || '',
      instagram: row.ig?.value || '',
      facebook: row.fb?.value || '',
      tagVal: row.tagVal?.value || '',
      osmPhoto
    };
  });
}

async function fetchOverpassRows(clauses, box, signal) {
  const { minLat: s, minLng: w, maxLat: n, maxLng: e } = box;
  const parts = [];
  for (const c of clauses) {
    const cleanTags = c.tags.map((t) => t.replace(/^"|"$/g, '')).join('|');
    parts.push(`nwr["${c.key}"~"^(${cleanTags})$"]["name"](${s},${w},${n},${e});`);
  }
  const ql = `[out:json][timeout:8];(${parts.join('')});out center 600;`;
  const { overpass: mirrors } = geoConfig();
  const localOnly = process.env.GEO_LOCAL_ONLY === '1' || process.env.GEO_EXTERNAL_DISABLED === '1';
  const maxAttempts = Math.min(2, mirrors.length);
  for (let i = 0; i < maxAttempts; i++) {
    if (signal?.aborted) return [];
    const mirrorUrl = mirrors[(_overpassMirrorIdx + i) % mirrors.length];
    if (localOnly && !require('../../geo/geoFetch').isSelfHostedUrl(mirrorUrl)) continue;
    try {
      const timeoutSig = AbortSignal.timeout(7500);
      const res = await fetch(mirrorUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': geoUserAgent() },
        body: `data=${encodeURIComponent(ql)}`,
        signal: signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig
      });
      if (!res.ok) continue;
      const json = await res.json();
      _overpassMirrorIdx = (_overpassMirrorIdx + i + 1) % mirrors.length;
      return (json?.elements || []).map((el) => {
        const tags = el.tags || {};
        const lat = Number(el.lat ?? el.center?.lat);
        const lng = Number(el.lon ?? el.center?.lon);
        return {
          name: String(tags.name || '').trim(),
          pt: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null,
          rawPhoneField: tags['contact:mobile'] || tags.phone || tags['contact:phone'] || '',
          street: tags['addr:street'] || '',
          website: tags.website || tags['contact:website'] || '',
          email: tags.email || tags['contact:email'] || '',
          instagram: tags['contact:instagram'] || tags.instagram || '',
          facebook: tags['contact:facebook'] || tags.facebook || '',
          tagVal: tags.amenity || tags.shop || tags.craft || tags.office || tags.tourism || tags.leisure || '',
          osmPhoto: String(tags.image || '').trim()
        };
      });
    } catch (_) {
      /* rotate to next Overpass mirror cleanly */
    }
  }
  return [];
}

async function queryOsmWithMirrors(clauses, box, city, signal) {
  return osmSemaphore.run(async () => {
    if (signal?.aborted) return [];
    const cfg = geoConfig();
    const now = Date.now();
    const localOnly = process.env.GEO_LOCAL_ONLY === '1' || process.env.GEO_EXTERNAL_DISABLED === '1';
    const rawQleverEnv = String(process.env.QLEVER_URL || '').trim();
    const qleverOff = /^(off|none|disabled|false|0)$/i.test(rawQleverEnv);
    if ((cfg.qlever || (!qleverOff && !localOnly)) && now >= _qleverCooldownUntil) {
      try {
        const rows = await fetchQleverRows(clauses, box, signal);
        _qleverFailures = 0;
        return rows;
      } catch (err) {
        if (signal?.aborted) return [];
        _qleverFailures += 1;
        const alreadyCooling = Date.now() < _qleverCooldownUntil;
        const cooldownMs = (err?.name === 'TypeError' || err?.name === 'TimeoutError') ? 5 * 60 * 1000 : 60 * 1000;
        _qleverCooldownUntil = Date.now() + cooldownMs;
        if (!alreadyCooling) {
          console.warn(`[OSM POI] QLever paused ${Math.round(cooldownMs / 1000)}s for ${city} (${err?.name || 'error'}) — failing over to Overpass mirrors.`);
        }
      }
    }
    return fetchOverpassRows(clauses, box, signal);
  });
}

async function scrapeOsmCommercialPois({
  category,
  city,
  country = 'IN',
  intentType = 'service',
  bounds,
  zone = null,
  onLead,
  signal
}) {
  if (signal?.aborted) return [];
  const clauses = resolveOsmTagFilter(category, intentType);
  const deltaDeg = Math.max(0.045, Math.min(0.09, (Number(zone?.radiusKm) || 4) / 111));
  const box = bounds || (zone ? {
    minLat: zone.lat - deltaDeg,
    maxLat: zone.lat + deltaDeg,
    minLng: zone.lng - deltaDeg,
    maxLng: zone.lng + deltaDeg
  } : null);
  if (!clauses?.length || !box) return [];

  // Snap bounding box to a ~11km grid cell so adjacent zone workers coalesce into a single query
  const gridBox = {
    minLat: Math.floor(box.minLat * 10) / 10,
    maxLat: Math.ceil(box.maxLat * 10) / 10,
    minLng: Math.floor(box.minLng * 10) / 10,
    maxLng: Math.ceil(box.maxLng * 10) / 10
  };
  const clauseSig = clauses.map((c) => `${c.key}:${c.tags.join(',')}`).join('|');
  const cacheKey = `${country}|${String(city || '').toLowerCase()}|${clauseSig}|${gridBox.minLat},${gridBox.minLng}`;

  pruneCache();
  let rawRows = OSM_CACHE.get(cacheKey)?.rows || null;
  if (!rawRows) {
    let flight = IN_FLIGHT_OSM.get(cacheKey);
    if (!flight) {
      flight = queryOsmWithMirrors(clauses, gridBox, city, signal).finally(() => IN_FLIGHT_OSM.delete(cacheKey));
      IN_FLIGHT_OSM.set(cacheKey, flight);
    }
    rawRows = await flight;
    if (Array.isArray(rawRows) && rawRows.length > 0) {
      OSM_CACHE.set(cacheKey, { rows: rawRows, expiresAt: Date.now() + OSM_CACHE_TTL_MS });
    }
  }

  const leads = [];
  for (const row of rawRows || []) {
    if (signal?.aborted) break;
    if (!row.name || !row.pt) continue;
    if (row.pt.lat < box.minLat || row.pt.lat > box.maxLat || row.pt.lng < box.minLng || row.pt.lng > box.maxLng) continue;

    const lead = shapeOsmRow({
      ...row,
      city,
      country,
      zoneName: zone?.name || city,
      category
    });
    leads.push(lead);
    if (typeof onLead === 'function') onLead(lead);
  }
  return leads;
}

function clearOsmCache() {
  OSM_CACHE.clear();
  IN_FLIGHT_OSM.clear();
  _qleverFailures = 0;
  _qleverCooldownUntil = 0;
}

module.exports = { scrapeOsmCommercialPois, resolveOsmTagFilter, clearOsmCache };
