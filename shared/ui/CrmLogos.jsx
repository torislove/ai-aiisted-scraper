import React from 'react';

/**
 * shared/ui/CrmLogos.jsx
 * Crisp inline SVG brand emblems + visual setup story specs for all 9 Scraper.co.in CRM connectors.
 */

export const CRM_VISUAL_META = {
  hubspot: {
    name: 'HubSpot CRM',
    tagline: 'Sync companies & decision makers straight to Contacts',
    setupTime: '30 sec',
    authBadge: 'Private App Token',
    accent: '#ff7a59',
    bg: '#fff5f2',
    planText: 'All Plans & API Scale',
    steps: [
      'Open HubSpot -> Settings -> Integrations -> Private Apps.',
      'Click "Create Private App" and enable crm.objects.contacts.write.',
      'Copy the pat-... token, paste below, and click Save & Test Ping.'
    ]
  },
  salesforce: {
    name: 'Salesforce',
    tagline: 'Push public local leads directly into Salesforce Leads object',
    setupTime: '60 sec',
    authBadge: 'OAuth Bearer',
    accent: '#00a1e0',
    bg: '#f0f9ff',
    planText: 'Pro, Scale & Enterprise',
    steps: [
      'Open Setup -> App Manager -> Connected App -> copy OAuth Token.',
      'Replace "your-instance" with your Salesforce My Domain subdomain.',
      'Save & Test Ping — leads map to Company, Phone, Email & Scraper.co.in source.'
    ]
  },
  zoho: {
    name: 'Zoho CRM',
    tagline: 'Native Zoho Leads creation across .in, .com & .eu data centers',
    setupTime: '45 sec',
    authBadge: 'Zoho OAuth',
    accent: '#e42527',
    bg: '#fff1f2',
    planText: 'All Plans & API Scale',
    steps: [
      'Open Zoho API Console -> Self Client -> ZohoCRM.modules.leads.CREATE.',
      'Pick endpoint matching your region (zohoapis.in for India, .com for US).',
      'Paste access token and enable Auto-Sync on every sweep completion.'
    ]
  },
  pipedrive: {
    name: 'Pipedrive',
    tagline: 'Instant Persons & Deal pipeline fueling for outbound reps',
    setupTime: '20 sec',
    authBadge: 'API Token',
    accent: '#017737',
    bg: '#ecfdf5',
    planText: 'All Plans & API Scale',
    steps: [
      'Open Pipedrive -> Settings -> Personal Preferences -> API.',
      'Copy your 40-character Personal API Token.',
      'Paste here — no URL change needed! Test Ping confirms delivery in ms.'
    ]
  },
  freshsales: {
    name: 'Freshsales',
    tagline: 'Push verified mobile + email business contacts into Freshworks',
    setupTime: '30 sec',
    authBadge: 'Token auth',
    accent: '#139a6e',
    bg: '#ecfdf5',
    planText: 'All Plans & API Scale',
    steps: [
      'Open Freshsales -> Profile Icon -> Settings -> API Settings.',
      'Copy your API key and your org domain (e.g. yourteam.freshsales.io).',
      'Save once and push any Client City or Master District folder in 1 click.'
    ]
  },
  leadsquared: {
    name: 'LeadSquared',
    tagline: 'Capture regional B2B & dealer leads directly into LSQ workflows',
    setupTime: '45 sec',
    authBadge: 'Access + Secret',
    accent: '#0284c7',
    bg: '#f0f9ff',
    planText: 'Pro, Scale & Enterprise',
    steps: [
      'Go to LeadSquared -> Settings -> API & Webhooks -> API Access Keys.',
      'Paste AccessKey into API Key and SecretKey into Secret below.',
      'Confirm your LSQ API region host and push leads automatically.'
    ]
  },
  google_sheets: {
    name: 'Google Sheets Webhook',
    tagline: 'Auto-append or generate styled Scraper.co.in sheets live',
    setupTime: '40 sec',
    authBadge: 'Apps Script WebApp',
    accent: '#0f9d58',
    bg: '#ecfdf5',
    planText: 'Free & All Plans',
    steps: [
      'Open any Google Sheet -> Extensions -> Apps Script -> paste 1-line script below.',
      'Click Deploy -> New deployment -> Web app -> Who has access: Anyone.',
      'Paste the /exec Web App URL — every sweep or click appends live rows!'
    ]
  },
  automation: {
    name: 'Zapier / Make / n8n',
    tagline: 'Trigger 5,000+ apps automatically on every verified lead batch',
    setupTime: '20 sec',
    authBadge: 'Signed Webhook',
    accent: '#ff4f00',
    bg: '#fff7ed',
    planText: 'All Plans & Developer API',
    steps: [
      'Create a Webhook / Catch Hook trigger in Zapier, Make.com, or n8n.',
      'Copy the unique https://hooks... URL and paste it below.',
      'Optionally generate a Secret so you can verify X-Scraper-Signature.'
    ]
  },
  custom_webhook: {
    name: 'Custom HMAC Webhook',
    tagline: 'Stream JSON batches into your own backend signed with SHA-256',
    setupTime: '30 sec',
    authBadge: 'HMAC-SHA256',
    accent: '#0b1220',
    bg: '#f8fafc',
    planText: 'Enterprise & Developer API',
    steps: [
      'Provide any HTTPS POST endpoint on your API server.',
      'Click Generate Secret to sign payloads via X-Scraper-Signature: sha256=...',
      'Receives normalized leads with phone, WhatsApp, email, zone & source metadata.'
    ]
  }
};

export function ScraperHubLogo({ size = 28 }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        background: 'linear-gradient(135deg, #d97706 0%, #b45309 100%)',
        color: '#ffffff',
        display: 'inline-grid',
        placeItems: 'center',
        fontWeight: 900,
        fontSize: Math.round(size * 0.5),
        boxShadow: '0 2px 6px rgba(180, 83, 9, 0.28)',
        flexShrink: 0
      }}
    >
      S
    </span>
  );
}

export function CrmBrandLogo({ id = 'custom_webhook', size = 28 }) {
  const meta = CRM_VISUAL_META[id] || CRM_VISUAL_META.custom_webhook;
  const s = Math.round(size * 0.58);
  const svgProps = { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round', strokeLinejoin: 'round' };

  const glyph = () => {
    switch (id) {
      case 'hubspot':
        return <svg {...svgProps}><circle cx="15" cy="9" r="3" /><circle cx="6.5" cy="14.5" r="2.2" /><circle cx="16.5" cy="18" r="2" /><path d="M12.7 10.9 8.5 13.4M15.4 12v4M15 3v3" /></svg>;
      case 'salesforce':
        return <svg {...svgProps}><path d="M6.5 17h10.2a3.8 3.8 0 0 0 .5-7.5A4.6 4.6 0 0 0 8.8 8 4 4 0 0 0 6.5 17z" /></svg>;
      case 'zoho':
        return <svg {...svgProps}><rect x="3" y="6" width="8.5" height="12" rx="2" /><rect x="12.5" y="6" width="8.5" height="12" rx="2" /><path d="M5.5 10h3.5l-3.5 4h3.5" /></svg>;
      case 'pipedrive':
        return <svg {...svgProps}><path d="M9 19V7.5a3.5 3.5 0 0 1 7 0V11a3.5 3.5 0 0 1-3.5 3.5H9" /></svg>;
      case 'freshsales':
        return <svg {...svgProps}><path d="M12 3a9 9 0 0 1 9 9v9h-9a9 9 0 0 1 0-18z" /><path d="M9.5 14.5 12 12l2.5 2.5" /></svg>;
      case 'leadsquared':
        return <svg {...svgProps}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M9 9v6h5M15 8h2v2" /></svg>;
      case 'google_sheets':
        return <svg {...svgProps}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 9h16M4 15h16M10 9v12" /></svg>;
      case 'automation':
        return <svg {...svgProps}><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>;
      default:
        return <svg {...svgProps}><path d="M18 16.5a3.5 3.5 0 0 1-4.8-3.2M6 16.5a3.5 3.5 0 0 0 4.8-3.2M12 7a3.5 3.5 0 1 1 0 7" /><circle cx="12" cy="5.5" r="1.5" /><circle cx="6.5" cy="17.5" r="1.5" /><circle cx="17.5" cy="17.5" r="1.5" /></svg>;
    }
  };

  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        background: meta.bg,
        color: meta.accent,
        border: `1px solid ${meta.accent}33`,
        display: 'inline-grid',
        placeItems: 'center',
        flexShrink: 0
      }}
    >
      {glyph()}
    </span>
  );
}
