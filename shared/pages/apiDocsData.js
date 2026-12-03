export const API_ENDPOINTS = [
  {
    id: 'health',
    group: 'Discovery & Master Geo',
    scope: 'client+master',
    method: 'GET',
    path: '/api/v1/health',
    desc: 'Verify API key status, API tier, scrape credits remaining, rate-limit quota, and capabilities.',
    params: 'Headers: x-api-key: sk_live_... (or Authorization: Bearer sk_live_...)',
    response: `{
  "ok": true,
  "service": "scraper-developer-api",
  "version": "v1",
  "editionScope": "both",
  "apiTier": "scale",
  "scrapeCreditsRemaining": 150,
  "rateLimitPerMin": 90,
  "capabilities": ["client-city-sweeps", "master-district-state-sweeps", "zones", "csv-vcf-export", "branded-shares", "crm-push", "sse-stream", "hmac-webhooks"]
}`
  },
  {
    id: 'suggest',
    group: 'Discovery & Master Geo',
    scope: 'client+master',
    method: 'GET',
    path: '/api/v1/suggest?q=paint+store+in+chilakaluripet&country=IN',
    desc: 'Resolve typo corrections, sovereign country mismatches, and subvectors (pass isMaster=1 for District/State promotion).',
    params: 'Query params: q (required), country (default IN), isMaster (0 | 1)',
    response: `{
  "ok": true,
  "query": "paint store in Chilakaluripet",
  "parsedCategory": "Paint Stores & Dealers",
  "parsedCity": "Chilakaluripet",
  "suggestions": []
}`
  },
  {
    id: 'zones',
    group: 'Discovery & Master Geo',
    scope: 'client',
    method: 'GET',
    path: '/api/v1/zones?city=Chilakaluripet&country=IN&zoneMode=smart',
    desc: 'Client Mode: Retrieve exact micro-zones/wards + district metadata for any city.',
    params: 'city (required), country (default IN), zoneMode (smart | all)',
    response: `{
  "ok": true,
  "city": "Chilakaluripet",
  "district": "Palnadu District",
  "country": "IN",
  "count": 29
}`
  },
  {
    id: 'master-labels',
    group: 'Discovery & Master Geo',
    scope: 'master',
    method: 'GET',
    path: '/api/v1/master/labels?country=US',
    desc: 'Get exact Level 1 (State/Nation/Emirate) & Level 2 (District/County/LGA) legal terminology for any country.',
    params: 'country: IN | US | GB | AU | AE (or admin-enabled market)',
    response: `{
  "ok": true,
  "country": "US",
  "labels": { "level1": "State", "level2": "County / Parish / Borough", "scopeText": "State · County / Parish" }
}`
  },
  {
    id: 'master-territories',
    group: 'Discovery & Master Geo',
    scope: 'master',
    method: 'GET',
    path: '/api/v1/master/territories?q=austin&country=US',
    desc: 'Master Mode: District/County/LGA/Emirate & State autocomplete only (automatically promotes bare cities to parent District/County).',
    params: 'q (prefix or city/district name), country, limit (1-25)',
    response: `{
  "ok": true,
  "masterOnlyRule": "District/County/LGA/Emirate and State/Territory sweeps only",
  "territories": [{ "name": "Travis County", "displayName": "Travis County, Texas", "scope": "district" }]
}`
  },
  {
    id: 'search',
    group: 'Sweeps & Control',
    scope: 'client',
    method: 'POST',
    path: '/api/v1/search',
    desc: 'Client Mode: Launch an async multi-zone city sweep (deducts 1 metered scrape credit) with webhook / CRM push.',
    params: 'Body: { query*, city*, country, zoneMode, maxLeads, webhookUrl, webhookSecret, crmConnectionId }',
    response: `{
  "ok": true,
  "edition": "client",
  "jobId": "sweep_m8x9k2a1",
  "status": "running",
  "totalZones": 29,
  "creditsRemaining": 49,
  "pollUrl": "/api/v1/jobs/sweep_m8x9k2a1",
  "exportCsvUrl": "/api/v1/jobs/sweep_m8x9k2a1/export?format=csv",
  "streamUrl": "/api/v1/stream/sweep_m8x9k2a1"
}`
  },
  {
    id: 'master-search',
    group: 'Sweeps & Control',
    scope: 'master',
    method: 'POST',
    path: '/api/v1/master/search',
    desc: 'Master Mode: Launch a full District/County/LGA/Emirate or State fleet sweep (strictly rejects standalone cities with 400).',
    params: 'Body: { query*, location* (District/County/State ONLY), country, maxLeads, maxStateDistricts }',
    response: `{
  "ok": true,
  "edition": "master",
  "jobId": "msweep_k92x1",
  "location": "Harris County, Texas",
  "totalZones": 18,
  "creditsRemaining": 149,
  "pollUrl": "/api/v1/jobs/msweep_k92x1"
}`
  },
  {
    id: 'jobs',
    group: 'Sweeps & Control',
    scope: 'client+master',
    method: 'GET',
    path: '/api/v1/jobs',
    desc: 'List all active and completed API jobs with live completedZones progress.',
    params: 'Header: x-api-key',
    response: `{
  "ok": true,
  "count": 1,
  "jobs": [{ "jobId": "sweep_m8x9k2a1", "status": "complete", "completedZones": 29, "totalZones": 29, "leadsHarvested": 48 }]
}`
  },
  {
    id: 'job',
    group: 'Sweeps & Control',
    scope: 'client+master',
    method: 'GET',
    path: '/api/v1/jobs/:jobId?phonesOnly=1&limit=100&offset=0',
    desc: 'Poll live zone progress, active workers, and paginated normalized JSON leads.',
    params: 'Path: jobId · Query: limit, offset, phonesOnly=1, verifiedOnly=1',
    response: `{
  "ok": true,
  "jobId": "sweep_m8x9k2a1",
  "status": "running",
  "completedZones": 12,
  "totalZones": 29,
  "currentZone": "Pandaripuram",
  "leads": [{ "name": "Jc Paints", "mobilePhone": "+91 99594 37819", "zone": "Pandaripuram", "district": "Palnadu District" }]
}`
  },
  {
    id: 'stop',
    group: 'Sweeps & Control',
    scope: 'client+master',
    method: 'POST',
    path: '/api/v1/jobs/:jobId/stop',
    desc: 'Pause/stop an active API sweep immediately and preserve harvested leads.',
    params: 'Path: jobId',
    response: `{ "ok": true, "status": "stopped", "stoppedAtZoneIndex": 12 }`
  },
  {
    id: 'resume',
    group: 'Sweeps & Control',
    scope: 'client+master',
    method: 'POST',
    path: '/api/v1/jobs/:jobId/resume',
    desc: 'Resume an interrupted sweep from its last saved zone checkpoint.',
    params: 'Path: jobId',
    response: `{ "ok": true, "sessionId": "sweep_m8x9k2a1", "resumedFromZone": 12 }`
  },
  {
    id: 'export',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'GET',
    path: '/api/v1/jobs/:jobId/export?format=csv',
    desc: 'Download UTF-8 BOM CSV (Google Sheets ready), multi-contact vCard (.vcf), or raw JSON.',
    params: 'Query: format=csv | vcf | json',
    response: `Name,Category,Ward,Phone,Mobile,WhatsApp,Email,Website,Address,City,Country,Source`
  },
  {
    id: 'shares',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'POST',
    path: '/api/v1/shares',
    desc: 'Create a branded contacts.scraper.co.in portal link with optional expiry & PIN lock.',
    params: 'Body: { jobId, title, customDomain, passcode, expiresInHours }',
    response: `{ "ok": true, "share": { "shareUrl": "https://contacts.scraper.co.in/s/abc", "csvUrl": "https://contacts.scraper.co.in/api/public/shares/abc/export?format=csv" } }`
  },
  {
    id: 'share-revoke',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'DELETE',
    path: '/api/v1/shares/:token',
    desc: 'Immediately revoke any public or PIN-locked shared contacts webpage.',
    params: 'Path: token',
    response: `{ "ok": true, "token": "abc", "revoked": true }`
  },
  {
    id: 'crm-push',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'POST',
    path: '/api/v1/crm/push',
    desc: 'Push any job or folder leads directly into a saved HubSpot, Salesforce, Zoho, Pipedrive, or Webhook CRM connection.',
    params: 'Body: { connectionId*, jobId | folderId }',
    response: `{ "ok": true, "totalRequested": 48, "totalDelivered": 48, "httpStatus": 200 }`
  },
  {
    id: 'stream',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'GET',
    path: '/api/v1/stream/:jobId',
    desc: 'Real-time Server-Sent Events stream emitting connected, lead, and done frames.',
    params: 'Content-Type: text/event-stream',
    response: `event: lead\ndata: {"name":"Jc Paints","mobilePhone":"+91 99594 37819"}\n\nevent: done\ndata: {"status":"complete"}`
  }
];

export const API_PRICING_TIERS = [
  { name: 'API Builder (Client)', price: '₹4,999/mo · $69/mo', quota: '50 City API Scrapes/mo · 30 req/min', concurrency: '3 concurrent jobs', note: 'REST + CSV/vCard + Share API' },
  { name: 'API Scale (Client + Master)', price: '₹14,999/mo · $199/mo', quota: '120 City + 30 District/State Scrapes · 90 req/min', concurrency: '8 concurrent jobs', note: 'SSE Streaming + CRM Sync + HMAC Webhooks' },
  { name: 'API Enterprise Fleet', price: '₹39,999/mo · $499/mo', quota: '500 City + 120 District/State Scrapes · 240 req/min', concurrency: '20 concurrent jobs', note: 'Dedicated Server RAM + Sub-account keys' }
];

export const API_ERRORS = [
  { code: '401', meaning: 'Missing or invalid x-api-key header' },
  { code: '402', meaning: 'API scrape credits exhausted — upgrade at /pricing?tab=api' },
  { code: '400', meaning: 'Invalid country, missing param, or city submitted to Master-only endpoint (CITY_NOT_ALLOWED_IN_MASTER)' },
  { code: '403', meaning: 'Key editionScope (client/master) mismatch' },
  { code: '429', meaning: 'Rate limit exceeded — honor X-RateLimit-Limit' }
];

export function buildApiSnippet(lang, baseOrigin = 'https://api.scraper.co.in', selectedId = 'search') {
  const origin = String(baseOrigin || 'https://api.scraper.co.in').replace(/\/+$/, '');
  const isMasterEndpoint = selectedId === 'master-search' || selectedId === 'master-territories' || selectedId === 'master-labels';
  if (lang === 'node') {
    if (isMasterEndpoint) {
      return `const res = await fetch('${origin}/api/v1/master/search', {
  method: 'POST',
  headers: { 'x-api-key': 'sk_live_YOUR_KEY', 'Content-Type': 'application/json' },
  body: JSON.stringify({
    query: 'paint store',
    location: 'Guntur District, Andhra Pradesh', // District or State ONLY
    country: 'IN',
    maxLeads: 500
  })
});
console.log(await res.json());`;
    }
    return `const res = await fetch('${origin}/api/v1/search', {
  method: 'POST',
  headers: { 'x-api-key': 'sk_live_YOUR_KEY', 'Content-Type': 'application/json' },
  body: JSON.stringify({
    query: 'paint store',
    city: 'Chilakaluripet',
    country: 'IN',
    maxLeads: 100,
    webhookUrl: 'https://crm.yourdomain.com/hooks/leads',
    webhookSecret: 'whsec_your_secret'
  })
});
console.log(await res.json());`;
  }
  if (lang === 'python') {
    if (isMasterEndpoint) {
      return `import requests
r = requests.post('${origin}/api/v1/master/search', headers={'x-api-key': 'sk_live_YOUR_KEY'}, json={
    'query': 'roofing contractors',
    'location': 'Harris County, Texas',  # County/District/LGA/State ONLY
    'country': 'US',
    'maxLeads': 500
})
print(r.json())`;
    }
    return `import requests
r = requests.post('${origin}/api/v1/search', headers={'x-api-key': 'sk_live_YOUR_KEY'}, json={
    'query': 'paint store',
    'city': 'Chilakaluripet',
    'country': 'IN',
    'maxLeads': 100
})
job = r.json()
csv_bytes = requests.get(f"${origin}{job['exportCsvUrl']}", headers={'x-api-key': 'sk_live_YOUR_KEY'}).content`;
  }
  if (isMasterEndpoint) {
    return `curl -X POST "${origin}/api/v1/master/search" \\
  -H "x-api-key: sk_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"query":"roofers","location":"Harris County, Texas","country":"US","maxLeads":500}'`;
  }
  return `curl -X POST "${origin}/api/v1/search" \\
  -H "x-api-key: sk_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"query":"paint store","city":"Chilakaluripet","country":"IN","maxLeads":100}'`;
}
