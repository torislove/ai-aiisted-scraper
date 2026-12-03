export const API_ENDPOINTS = [
  {
    id: 'health',
    group: 'Health & Discovery',
    method: 'GET',
    path: '/api/v1/health',
    desc: 'Verify API key status, rate-limit quota, capabilities, and usage.',
    params: 'Headers: x-api-key: sk_live_... (or Authorization: Bearer sk_live_...)',
    response: `{
  "ok": true,
  "service": "scraper-developer-api",
  "version": "v1",
  "rateLimitPerMin": 60,
  "capabilities": ["search", "zones", "suggest", "csv-vcf-export", "branded-shares", "crm-push", "sse-stream"]
}`
  },
  {
    id: 'suggest',
    group: 'Health & Discovery',
    method: 'GET',
    path: '/api/v1/suggest?q=paint+store+in+chilakaluripet&country=IN',
    desc: 'Resolve typo corrections, sovereign country mismatches, and subvectors.',
    params: 'Query params: q (required), country (default IN)',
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
    group: 'Health & Discovery',
    method: 'GET',
    path: '/api/v1/zones?city=Chilakaluripet&country=IN&zoneMode=smart',
    desc: 'Retrieve exact micro-zones/wards + district metadata for any city.',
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
    id: 'search',
    group: 'Sweeps & Control',
    method: 'POST',
    path: '/api/v1/search',
    desc: 'Launch an async multi-zone sweep with auto-stop limit & optional webhook / CRM push.',
    params: 'Body: { query*, city*, country, zoneMode, maxLeads, webhookUrl, webhookSecret, crmConnectionId }',
    response: `{
  "ok": true,
  "jobId": "sweep_m8x9k2a1",
  "status": "running",
  "totalZones": 29,
  "maxLeads": 200,
  "pollUrl": "/api/v1/jobs/sweep_m8x9k2a1",
  "exportCsvUrl": "/api/v1/jobs/sweep_m8x9k2a1/export?format=csv",
  "streamUrl": "/api/v1/stream/sweep_m8x9k2a1"
}`
  },
  {
    id: 'jobs',
    group: 'Sweeps & Control',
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
    method: 'POST',
    path: '/api/v1/jobs/:jobId/stop',
    desc: 'Pause/stop an active API sweep immediately and preserve harvested leads.',
    params: 'Path: jobId',
    response: `{ "ok": true, "status": "stopped", "stoppedAtZoneIndex": 12 }`
  },
  {
    id: 'export',
    group: 'Exports & Shares',
    method: 'GET',
    path: '/api/v1/jobs/:jobId/export?format=csv',
    desc: 'Download UTF-8 BOM CSV, multi-contact vCard (.vcf), or raw JSON.',
    params: 'Query: format=csv | vcf | json',
    response: `Name,Category,Ward,Phone,Mobile,WhatsApp,Email,Website,Address,City,Country`
  },
  {
    id: 'shares',
    group: 'Exports & Shares',
    method: 'POST',
    path: '/api/v1/shares',
    desc: 'Generate a branded custom-domain portal link & direct CSV download URL.',
    params: 'Body: { jobId, title, customDomain, passcode, expiresInHours }',
    response: `{ "ok": true, "share": { "shareUrl": "https://leads.yourdomain.com/s/abc", "csvUrl": "https://leads.yourdomain.com/api/public/shares/abc/export?format=csv" } }`
  },
  {
    id: 'crm-push',
    group: 'CRM & Streaming',
    method: 'POST',
    path: '/api/v1/crm/push',
    desc: 'Push any job or folder leads directly into a saved HubSpot/Zoho/Webhook CRM connection.',
    params: 'Body: { connectionId*, jobId | folderId }',
    response: `{ "ok": true, "totalRequested": 48, "totalDelivered": 48, "httpStatus": 200 }`
  },
  {
    id: 'stream',
    group: 'CRM & Streaming',
    method: 'GET',
    path: '/api/v1/stream/:jobId',
    desc: 'Real-time Server-Sent Events stream emitting connected, lead, and done frames.',
    params: 'Content-Type: text/event-stream',
    response: `event: lead\ndata: {"name":"Jc Paints","mobilePhone":"+91 99594 37819"}\n\nevent: done\ndata: {"status":"complete"}`
  }
];

export const API_PRICING_TIERS = [
  { name: 'Pro Developer', quota: '30 req/min', concurrency: '2 jobs', note: 'REST + CSV + Share API' },
  { name: 'Enterprise API', quota: '120 req/min', concurrency: '10 jobs', note: 'SSE Streaming + CRM Sync + HMAC Webhooks' }
];

export const API_ERRORS = [
  { code: '401', meaning: 'Missing or invalid x-api-key header' },
  { code: '400', meaning: 'Invalid country or missing query/city parameter' },
  { code: '429', meaning: 'Rate limit exceeded — honor X-RateLimit-Limit' }
];

export function buildApiSnippet(lang, baseOrigin = 'https://api.scraper.co.in') {
  const origin = String(baseOrigin || 'https://api.scraper.co.in').replace(/\/+$/, '');
  if (lang === 'node') {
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
  return `curl -X POST "${origin}/api/v1/search" \\
  -H "x-api-key: sk_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"query":"paint store","city":"Chilakaluripet","country":"IN","maxLeads":100}'`;
}
