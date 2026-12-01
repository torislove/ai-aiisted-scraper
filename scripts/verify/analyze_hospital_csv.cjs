'use strict';

/**
 * Quick quality audit for a scraped markdown-table CSV export.
 * Usage: node scripts/verify/analyze_hospital_csv.cjs <file>
 */

const fs = require('fs');

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/verify/analyze_hospital_csv.cjs <file>');
  process.exit(1);
}

const raw = fs.readFileSync(file, 'utf8').split(/\r?\n/);
const rows = raw.filter((l) => l.trim().startsWith('|'));
if (rows.length < 2) {
  console.error('no markdown table rows found');
  process.exit(1);
}

const cells = (line) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const headers = cells(rows[0]);
const idx = (name) => headers.findIndex((h) => h.toLowerCase() === name.toLowerCase());
const col = {
  name: idx('Business Name'),
  category: idx('Category'),
  subcategory: idx('Subcategory'),
  intent: idx('Business Intent'),
  phone: idx('Primary Mobile'),
  secondary: idx('Secondary / STD Phone'),
  website: idx('Website'),
  area: idx('Area'),
  address: idx('Address'),
  city: idx('City'),
  state: idx('State'),
  zip: idx('Pincode'),
  country: idx('Country'),
  rating: idx('Rating'),
  reviews: idx('Reviews'),
  source: idx('Scrape Source'),
  folder: idx('Search Folder')
};

const data = rows.slice(2).map((line) => {
  const c = cells(line);
  const get = (i) => (i >= 0 ? String(c[i] || '').trim() : '');
  return {
    name: get(col.name),
    category: get(col.category),
    subcategory: get(col.subcategory),
    intent: get(col.intent),
    phone: get(col.phone),
    secondary: get(col.secondary),
    website: get(col.website),
    area: get(col.area),
    address: get(col.address),
    city: get(col.city),
    state: get(col.state),
    zip: get(col.zip),
    country: get(col.country),
    rating: get(col.rating),
    reviews: get(col.reviews),
    source: get(col.source),
    folder: get(col.folder)
  };
}).filter((r) => r.name);

const top = (arr, n = 12) => {
  const m = new Map();
  for (const v of arr) m.set(v || '(empty)', (m.get(v || '(empty)') || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
};

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const uniq = (keys) => new Set(keys).size;

const nameKeys = data.map((r) => norm(r.name));
const nameAddrKeys = data.map((r) => `${norm(r.name)}|${norm(r.address)}`);
const phoneKeys = data.map((r) => String(r.phone || '').replace(/\D/g, '')).filter((p) => p.length >= 7);

const boroughs = ['manhattan', 'brooklyn', 'bronx', 'queens', 'staten island'];
const boroughCount = Object.fromEntries(boroughs.map((b) => [b, 0]));
for (const r of data) {
  const t = `${r.city} ${r.area} ${r.address}`.toLowerCase();
  for (const b of boroughs) if (t.includes(b)) boroughCount[b] += 1;
}

const nameBuckets = {
  'hospital in name': /\bhospitals?\b/i,
  'medical center': /\bmedical\s*cent(?:er|re)\b/i,
  'clinic': /\bclinics?\b/i,
  'urgent care': /\burgent\s*care\b/i,
  'surgery/surgical': /\bsurg(?:ery|ical|eon)\b/i,
  'pharmacy': /\bpharmac|chemist|drug\s*store\b/i,
  'lab/diagnostic/imaging': /\blab(?:oratory)?\b|diagnostic|imaging|radiology|pathology/i,
  'rehab/nursing/hospice': /\brehab|nursing|hospice|long[\s-]*term\s*care\b/i,
  'dental': /\bdental|dentist|orthodont/i,
  'eye': /\beye\b|ophthalm|optical|optometry/i,
  'cancer': /\bcancer|oncolog/i,
  'children/pediatric': /\bchildren|pediatric|paediatric/i,
  'psych/behavioral': /\bpsych|behavioral|mental\s*health|addiction/i
};

const buckets = {};
for (const [label, re] of Object.entries(nameBuckets)) buckets[label] = data.filter((r) => re.test(r.name)).length;

const namedHospital = data.filter((r) => /\bhospitals?\b/i.test(r.name));
const nonHospitalNames = data.filter((r) => !/\bhospitals?\b/i.test(r.name));

const pct = (n) => `${((n / data.length) * 100).toFixed(1)}%`;
const has = (v) => Boolean(String(v || '').trim());

console.log('rows', data.length, '| unique names', uniq(nameKeys), '| unique name+address', uniq(nameAddrKeys));
console.log('duplicate rows by name', data.length - uniq(nameKeys), '| by name+address', data.length - uniq(nameAddrKeys));
console.log('has phone', data.filter((r) => has(r.phone)).length, `(${pct(data.filter((r) => has(r.phone)).length)})`, '| valid-ish phone', phoneKeys.length, '| unique phones', uniq(phoneKeys));
console.log('has website', data.filter((r) => has(r.website)).length, '| has address', data.filter((r) => has(r.address)).length, '| has zip', data.filter((r) => has(r.zip)).length);
console.log('has rating', data.filter((r) => has(r.rating)).length, '| has reviews', data.filter((r) => has(r.reviews)).length);
console.log('\nstate', top(data.map((r) => r.state), 6));
console.log('country', top(data.map((r) => r.country), 6));
console.log('\nborough hits', boroughCount);
console.log('\ncity top', top(data.map((r) => r.city), 15));
console.log('\ncategory top', top(data.map((r) => r.category), 12));
console.log('\nsubcategory top', top(data.map((r) => r.subcategory), 12));
console.log('\nintent', top(data.map((r) => r.intent), 8));
console.log('\nsource', top(data.map((r) => r.source), 10));
console.log('\nsearch folder', top(data.map((r) => r.folder), 6));
console.log('\nname buckets', buckets);
console.log('named hospital', namedHospital.length, `(${pct(namedHospital.length)})`, '| unique', uniq(namedHospital.map((r) => norm(r.name))));
console.log('\nnon-hospital name samples');
for (const r of nonHospitalNames.slice(0, 15)) console.log(' -', r.name, '|', r.category, '|', r.subcategory);
console.log('\nduplicate name samples');
const dupes = [...nameKeys.reduce((m, k, i) => { if (!k) return m; if (!m.has(k)) m.set(k, []); m.get(k).push(data[i]); return m; }, new Map()).entries()].filter(([, v]) => v.length > 1).slice(0, 5);
for (const [k, v] of dupes) console.log(' -', k, '×', v.length, '|', v[0].address.slice(0, 60));
