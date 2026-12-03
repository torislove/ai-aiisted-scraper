export const API_WORKFLOW_STEPS = [
  { step: '1', title: 'Get Your API Key', desc: 'Generate a workspace key in 1 click or request a custom high-volume key from Admin.', targetTab: 'my-keys' },
  { step: '2', title: 'Start Client or Master Sweep', desc: 'Call /api/v1/search for a city/mandal, or /api/v1/master/search for a full District/State.', targetEndpoint: 'search' },
  { step: '3', title: 'Stream or Export Leads', desc: 'Read live SSE leads via /stream/:jobId or download clean CSV, vCard, or Share links.', targetEndpoint: 'export' },
  { step: '4', title: 'Auto-Sync to Your CRM', desc: 'Pass crmConnectionId or call /api/v1/crm/push to send leads straight into HubSpot, Zoho, or Sheets.', targetEndpoint: 'crm-push' }
];

export const API_ENDPOINTS = [
  {
    id: 'health',
    group: 'Discovery & Master Geo',
    scope: 'client+master',
    method: 'GET',
    path: '/api/v1/health',
    plainTitle: 'Check Your Key & Remaining Credits',
    whoIsItFor: 'Any developer setting up a connection for the first time',
    howItWorks: 'Send your x-api-key header to verify it is active, see your rate limit, and check how many scrape credits remain.',
    desc: 'Verify API key status, API tier, scrape credits remaining, rate-limit quota, and capabilities.',
    params: 'Headers: x-api-key: sk_live_... (or Authorization: Bearer sk_live_...)',
    fields: [
      { name: 'x-api-key', req: 'Required', meaning: 'Your secret Scraper.co.in API key (starts with sk_live_).' }
    ],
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
    plainTitle: 'Auto-Parse Category & Location',
    whoIsItFor: 'Search bars, chatbots, or forms accepting natural-language user queries',
    howItWorks: 'Fixes typos, detects the country automatically, and splits "paint store in chilakaluripet" into clean category + location fields.',
    desc: 'Resolve typo corrections, sovereign country mismatches, and subvectors (pass isMaster=1 for District/State promotion).',
    params: 'Query params: q (required), country (default IN), isMaster (0 | 1)',
    fields: [
      { name: 'q', req: 'Required', meaning: 'Free-text search like "paint store in chilakaluripet".' },
      { name: 'country', req: 'Optional', meaning: '2-letter country code: IN, US, GB, AU, or AE (default IN).' },
      { name: 'isMaster', req: 'Optional', meaning: 'Set 1 to promote cities into parent District/County/State.' }
    ],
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
    plainTitle: 'Preview City Wards & Micro-Zones',
    whoIsItFor: 'Client apps showing coverage zones before starting a city scrape',
    howItWorks: 'Returns every ward, town, and neighbourhood grid pin for a city or mandal without spending a scrape credit.',
    desc: 'Client Mode: Retrieve exact micro-zones/wards + district metadata for any city.',
    params: 'city (required), country (default IN), zoneMode (smart | all)',
    fields: [
      { name: 'city', req: 'Required', meaning: 'City, town, or mandal name (e.g. Chilakaluripet, Houston).' },
      { name: 'zoneMode', req: 'Optional', meaning: 'smart (core wards) or all (maximum grid density).' }
    ],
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
    plainTitle: 'Get Country Admin Terminology',
    whoIsItFor: 'Multi-country SaaS UIs adapting labels for IN, US, GB, AU, and AE',
    howItWorks: 'Returns local terms like District/Mandal/Village (IN), County/Township (US), or Emirate/Municipality (AE).',
    desc: 'Get exact Level 1 (State/Nation/Emirate) & Level 2 (District/County/LGA) legal terminology for any country.',
    params: 'country: IN | US | GB | AU | AE (or admin-enabled market)',
    fields: [
      { name: 'country', req: 'Optional', meaning: '2-letter ISO market code (IN, US, GB, AU, AE).' }
    ],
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
    plainTitle: 'Autocomplete Districts & States Only',
    whoIsItFor: 'Master Fleet integrations validating District, County, LGA, or State inputs',
    howItWorks: 'Automatically maps bare city names (like "Austin") to their parent County/District ("Travis County, Texas") so Master sweeps never fail.',
    desc: 'Master Mode: District/County/LGA/Emirate & State autocomplete only (automatically promotes bare cities to parent District/County).',
    params: 'q (prefix or city/district name), country, limit (1-25)',
    fields: [
      { name: 'q', req: 'Required', meaning: 'District, State, or city prefix to resolve to a Master territory.' },
      { name: 'limit', req: 'Optional', meaning: 'Max results to return (1-25).' }
    ],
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
    plainTitle: 'Start a City / Town / Mandal Scrape',
    whoIsItFor: 'Sales teams, local SaaS apps, and agencies collecting city-level business leads',
    howItWorks: 'Starts a background scrape for a city/town/mandal, deducts 1 credit, and returns jobId + export/stream URLs immediately.',
    desc: 'Client Mode: Launch an async multi-zone city sweep (deducts 1 metered scrape credit) with webhook / CRM push.',
    params: 'Body: { query*, city*, country, zoneMode, maxLeads, webhookUrl, webhookSecret, crmConnectionId }',
    fields: [
      { name: 'query', req: 'Required', meaning: 'Business category (e.g. "paint store", "dental clinic").' },
      { name: 'city', req: 'Required', meaning: 'Target city, town, or mandal.' },
      { name: 'crmConnectionId', req: 'Optional', meaning: 'Saved CRM ID — auto-pushes all leads when done!' },
      { name: 'webhookUrl', req: 'Optional', meaning: 'Your HTTPS webhook URL for HMAC-signed completion alerts.' }
    ],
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
    plainTitle: 'Start a Full District or State Fleet Scrape',
    whoIsItFor: 'Enterprise data pipelines scraping every HQ ward, town, mandal & village',
    howItWorks: 'Accepts only Districts, Counties, LGAs, Emirates, or States (rejects standalone cities with HTTP 400) and sweeps all 4 territory stages.',
    desc: 'Master Mode: Launch a full District/County/LGA/Emirate or State fleet sweep (strictly rejects standalone cities with 400).',
    params: 'Body: { query*, location* (District/County/State ONLY), country, maxLeads, maxStateDistricts }',
    fields: [
      { name: 'query', req: 'Required', meaning: 'Business category to extract across the entire territory.' },
      { name: 'location', req: 'Required', meaning: 'District or State name ONLY (e.g. "Guntur District", "Harris County").' },
      { name: 'maxLeads', req: 'Optional', meaning: '0 for unlimited extraction across all zones.' }
    ],
    response: `{
  "ok": true,
  "edition": "master",
  "jobId": "msweep_k92x1",
  "location": "Harris County, Texas",
  "totalZones": 982,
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
    plainTitle: 'List All Running & Finished Scrapes',
    whoIsItFor: 'Dashboards and background workers tracking job history',
    howItWorks: 'Lists every scrape job started by your API key along with zone completion counts and total leads found.',
    desc: 'List all active and completed API jobs with live completedZones progress.',
    params: 'Header: x-api-key',
    fields: [{ name: 'x-api-key', req: 'Required', meaning: 'Scopes results to jobs created by this key.' }],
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
    plainTitle: 'Fetch Leads & Live Progress for a Job',
    whoIsItFor: 'Apps polling for verified phone numbers, emails, and zone progress',
    howItWorks: 'Poll every 3-5 seconds to see completedZones vs totalZones and paginate through verified leads in JSON.',
    desc: 'Poll live zone progress, active workers, and paginated normalized JSON leads.',
    params: 'Path: jobId · Query: limit, offset, phonesOnly=1, verifiedOnly=1',
    fields: [
      { name: 'phonesOnly', req: 'Optional', meaning: 'Set 1 to only return businesses that have a phone/mobile number.' },
      { name: 'limit / offset', req: 'Optional', meaning: 'Paginate large district jobs cleanly (e.g. limit=100&offset=0).' }
    ],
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
    plainTitle: 'Pause / Stop a Running Scrape',
    whoIsItFor: 'Operators who want to halt a sweep early without losing leads',
    howItWorks: 'Stops workers cleanly and saves all leads already harvested up to the current zone.',
    desc: 'Pause/stop an active API sweep immediately and preserve harvested leads.',
    params: 'Path: jobId',
    fields: [{ name: 'jobId', req: 'Required', meaning: 'The jobId returned when the sweep started.' }],
    response: `{ "ok": true, "status": "stopped", "stoppedAtZoneIndex": 12 }`
  },
  {
    id: 'resume',
    group: 'Sweeps & Control',
    scope: 'client+master',
    method: 'POST',
    path: '/api/v1/jobs/:jobId/resume',
    plainTitle: 'Resume From Last Saved Zone',
    whoIsItFor: 'Long district/state sweeps paused or interrupted mid-way',
    howItWorks: 'Continues scraping from stoppedAtZoneIndex with zero duplicate work or extra credit charge.',
    desc: 'Resume an interrupted sweep from its last saved zone checkpoint.',
    params: 'Path: jobId',
    fields: [{ name: 'jobId', req: 'Required', meaning: 'Paused jobId to continue.' }],
    response: `{ "ok": true, "sessionId": "sweep_m8x9k2a1", "resumedFromZone": 12 }`
  },
  {
    id: 'export',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'GET',
    path: '/api/v1/jobs/:jobId/export?format=csv',
    plainTitle: 'Download CSV, vCard (.vcf), or JSON',
    whoIsItFor: 'Teams importing into Excel, Google Sheets, or mobile phonebooks',
    howItWorks: 'Streams a ready-to-open UTF-8 CSV, a multi-contact .vcf file for phones, or raw JSON.',
    desc: 'Download UTF-8 BOM CSV (Google Sheets ready), multi-contact vCard (.vcf), or raw JSON.',
    params: 'Query: format=csv | vcf | json',
    fields: [{ name: 'format', req: 'Optional', meaning: 'csv (default), vcf (phone contacts), or json.' }],
    response: `Name,Category,Ward,Phone,Mobile,WhatsApp,Email,Website,Address,City,Country,Source`
  },
  {
    id: 'shares',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'POST',
    path: '/api/v1/shares',
    plainTitle: 'Create a Branded Client Share Link',
    whoIsItFor: 'Agencies sharing live lead tables with clients via contacts.scraper.co.in',
    howItWorks: 'Generates a public or PIN-locked webpage URL where clients can browse, search, and download leads.',
    desc: 'Create a branded contacts.scraper.co.in portal link with optional expiry & PIN lock.',
    params: 'Body: { jobId, title, customDomain, passcode, expiresInHours }',
    fields: [
      { name: 'jobId', req: 'Required', meaning: 'Completed or active job ID to publish.' },
      { name: 'passcode', req: 'Optional', meaning: '4-6 digit PIN lock for private client delivery.' }
    ],
    response: `{ "ok": true, "share": { "shareUrl": "https://contacts.scraper.co.in/s/abc", "csvUrl": "https://contacts.scraper.co.in/api/public/shares/abc/export?format=csv" } }`
  },
  {
    id: 'share-revoke',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'DELETE',
    path: '/api/v1/shares/:token',
    plainTitle: 'Revoke a Public Share Link',
    whoIsItFor: 'Admins expiring or disabling a client portal URL immediately',
    howItWorks: 'Deletes access to the shared contacts.scraper.co.in/s/:token link instantly.',
    desc: 'Immediately revoke any public or PIN-locked shared contacts webpage.',
    params: 'Path: token',
    fields: [{ name: 'token', req: 'Required', meaning: 'The share token at the end of shareUrl.' }],
    response: `{ "ok": true, "token": "abc", "revoked": true }`
  },
  {
    id: 'crm-push',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'POST',
    path: '/api/v1/crm/push',
    plainTitle: 'Push Leads Straight Into Your CRM',
    whoIsItFor: 'Businesses syncing scraped folders to HubSpot, Zoho, Salesforce, Pipedrive, or Sheets',
    howItWorks: 'Takes any saved CRM connectionId + jobId/folderId and pushes normalized contacts in batches of 25.',
    desc: 'Push any job or folder leads directly into a saved HubSpot, Salesforce, Zoho, Pipedrive, or Webhook CRM connection.',
    params: 'Body: { connectionId*, jobId | folderId }',
    fields: [
      { name: 'connectionId', req: 'Required', meaning: 'ID of your saved connection from the /crm page.' },
      { name: 'jobId / folderId', req: 'Required', meaning: 'Source job or folder to push into that CRM.' }
    ],
    response: `{ "ok": true, "totalRequested": 48, "totalDelivered": 48, "httpStatus": 200 }`
  },
  {
    id: 'stream',
    group: 'Exports, Portal & CRM',
    scope: 'client+master',
    method: 'GET',
    path: '/api/v1/stream/:jobId',
    plainTitle: 'Stream Leads Live in Real Time (SSE)',
    whoIsItFor: 'Real-time UIs and node/python listeners that want leads the second they are found',
    howItWorks: 'Opens a Server-Sent Events stream emitting "lead" events as each business is verified and "done" when complete.',
    desc: 'Real-time Server-Sent Events stream emitting connected, lead, and done frames.',
    params: 'Content-Type: text/event-stream',
    fields: [{ name: 'jobId', req: 'Required', meaning: 'Running job ID to subscribe to.' }],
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
