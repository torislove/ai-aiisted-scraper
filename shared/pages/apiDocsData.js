export const API_ENDPOINTS = [
  {
    id: 'health',
    method: 'GET',
    path: '/api/v1/health',
    desc: 'Verify API key status, per-minute rate limit, and live usage count.',
    params: 'Header: x-api-key: sk_live_... (or Authorization: Bearer sk_live_...)',
    response: `{
  "ok": true,
  "service": "scraper-developer-api",
  "version": "v1",
  "keyPrefix": "sk_live_a1b2c3d4",
  "rateLimitPerMin": 30,
  "usageCount": 14,
  "timestamp": "2026-12-01T09:25:00.000Z"
}`
  },
  {
    id: 'zones',
    method: 'GET',
    path: '/api/v1/zones?city=Hyderabad&country=IN&zoneMode=smart',
    desc: 'Retrieve genuine municipal zones/wards for any supported market.',
    params: 'city (required), country (default: IN), zoneMode (smart | all, default: smart)',
    response: `{
  "ok": true,
  "city": "Hyderabad",
  "country": "IN",
  "zoneMode": "smart",
  "count": 48,
  "zones": [
    { "name": "Banjara Hills", "lat": 17.4156, "lng": 78.4347 },
    { "name": "Jubilee Hills", "lat": 17.4326, "lng": 78.4071 }
  ]
}`
  },
  {
    id: 'search',
    method: 'POST',
    path: '/api/v1/search',
    desc: 'Start an asynchronous multi-zone extraction & contact-enrichment job.',
    params: 'JSON body: { query* , city* , country ("IN"), zoneMode ("smart"|"all"), maxLeads (0..1000, default 200) }',
    response: `{
  "ok": true,
  "jobId": "sweep_m8x9k2a1",
  "status": "running",
  "query": "Hospitals",
  "city": "Hyderabad",
  "country": "IN",
  "pollUrl": "/api/v1/jobs/sweep_m8x9k2a1",
  "streamUrl": "/api/v1/stream/sweep_m8x9k2a1"
}`
  },
  {
    id: 'job',
    method: 'GET',
    path: '/api/v1/jobs/:jobId',
    desc: 'Poll zone progress and all normalized JSON leads harvested so far.',
    params: 'Path: jobId (returned by POST /api/v1/search)',
    response: `{
  "ok": true,
  "jobId": "sweep_m8x9k2a1",
  "status": "running",
  "completedZones": 12,
  "totalZones": 48,
  "count": 146,
  "leads": [
    {
      "id": "lead_9f8e7d6c",
      "name": "Care Hospitals Banjara Hills",
      "category": "Hospital",
      "phone": "+91 40 6165 6565",
      "mobilePhone": "+91 98480 00000",
      "mobileVerified": "Yes",
      "whatsappLink": "https://wa.me/919848000000",
      "email": "info@carehospitals.com",
      "emailVerified": true,
      "website": "https://www.carehospitals.com",
      "city": "Hyderabad",
      "country": "IN"
    }
  ]
}`
  },
  {
    id: 'stream',
    method: 'GET',
    path: '/api/v1/stream/:jobId',
    desc: 'Subscribe to real-time SSE events (connected, lead, done) as records arrive.',
    params: 'Path: jobId · Content-Type: text/event-stream (emits every 2s until complete)',
    response: `event: connected
data: {"jobId":"sweep_m8x9k2a1","ts":1796116400000}

event: lead
data: {"id":"lead_9f8e7d6c","name":"Care Hospitals Banjara Hills","phone":"+91 40 6165 6565"}

event: done
data: {"jobId":"sweep_m8x9k2a1","status":"completed","count":146}`
  }
];

export const API_PRICING_TIERS = [
  {
    name: 'Enterprise Master',
    scrapes: '150 Full Scrapes / mo',
    apiSpec: 'Developer API v1 + 16 RAM Lanes',
    prices: '₹9,999 · $179 · £139 · A$269 · AED 649'
  },
  {
    name: 'Premium Server Access',
    scrapes: '500 Full Scrapes / mo',
    apiSpec: '120 req/min API v1 + Dedicated Server RAM',
    prices: '₹19,999 · $349 · £279 · A$529 · AED 1,299'
  },
  {
    name: '100 Agency Scrapes Pack',
    scrapes: '100 Full Scrapes (Never Expires)',
    apiSpec: 'Developer API v1 + Priority Compute',
    prices: '₹11,999 · $299 · £239 · A$449 · AED 1,099'
  }
];

export const API_ERRORS = [
  { code: '400', title: 'Bad Request', detail: 'Missing required query/city parameter or disabled country code.' },
  { code: '401', title: 'Unauthorized', detail: 'Missing, invalid, or revoked x-api-key header.' },
  { code: '429', title: 'Rate Limited', detail: 'Per-minute key rate limit exceeded (configurable 5–600 req/min).' },
  { code: '503', title: 'Unavailable', detail: 'Search orchestrator temporarily unavailable or restarting.' }
];

export function buildApiSnippet(lang, base) {
  if (lang === 'python') {
    return `import requests\n\nresp = requests.post(\n    "${base}/api/v1/search",\n    headers={"x-api-key": "sk_live_YOUR_KEY"},\n    json={"query": "Hospitals", "city": "Hyderabad", "country": "IN", "maxLeads": 200}\n)\njob = resp.json()\nprint(job["jobId"], job["pollUrl"])`;
  }
  if (lang === 'javascript') {
    return `const res = await fetch("${base}/api/v1/search", {\n  method: "POST",\n  headers: { "Content-Type": "application/json", "x-api-key": "sk_live_YOUR_KEY" },\n  body: JSON.stringify({ query: "Hospitals", city: "Hyderabad", country: "IN", maxLeads: 200 })\n});\nconst job = await res.json();\nconsole.log(job.jobId, job.streamUrl);`;
  }
  return `curl -X POST "${base}/api/v1/search" \\\n  -H "Content-Type: application/json" \\\n  -H "x-api-key: sk_live_YOUR_KEY" \\\n  -d '{"query":"Hospitals","city":"Hyderabad","country":"IN","zoneMode":"smart","maxLeads":200}'`;
}
