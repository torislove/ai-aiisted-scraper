'use strict';

/**
 * server/src/engines/registries/intlPractitionerEngine.js
 * Sovereign International Practitioner Registry Engine (GB, AU, AE).
 * Queries authoritative country-specific practitioner directories via native HTTP/SERP
 * (Doctify / TopDoctors UK, HealthEngine / Whitecoat AU, Okadoc / Medcare AE)
 * with strict entityType: 'individual' preservation.
 */

const { normalizeLead } = require('../contract');
const { extractPhonesFromText } = require('../phoneUtils');
const { isUnsafeLeadOrUrl } = require('../../taxonomy/safetyFilter');
const { classifyQuery, passesUniversalPurityGate } = require('../../taxonomy/classifier');

const REGISTRY_SPEC_ANCHOR_RE = /\b(dentist\w*|dental|orthodont\w*|endodont\w*|dermatolog\w*|cardiolog\w*|orthop[ae]d\w*|pediatr\w*|paediatr\w*|gyna?ecolog\w*|obstetr\w*|ophthalmolog\w*|neurolog\w*|neurosurg\w*|gastroenterolog\w*|urolog\w*|nephrolog\w*|oncolog\w*|endocrinolog\w*|diabetolog\w*|pulmonolog\w*|psychiatr\w*|psycholog\w*|otolaryngolog\w*|\bent\b|general\s*practitioner\w*|family\s*medicine|physiotherap\w*)\b/i;

const REGISTRY_DOMAINS_BY_COUNTRY = {
  GB: [
    { host: 'doctify.com', source: 'uk_doctify_registry', label: 'GMC / Doctify UK Specialist' },
    { host: 'topdoctors.co.uk', source: 'uk_topdoctors_registry', label: 'UK TopDoctors Registry' }
  ],
  AU: [
    { host: 'healthengine.com.au', source: 'au_healthengine_registry', label: 'AHPRA / HealthEngine AU' },
    { host: 'hotdoc.com.au', source: 'au_hotdoc_registry', label: 'HotDoc AU Practitioner' }
  ],
  AE: [
    { host: 'okadoc.com', source: 'ae_okadoc_registry', label: 'DHA / MoHAP Practitioner AE' },
    { host: 'medarabia.com', source: 'ae_medarabia_registry', label: 'UAE Medical Directory' }
  ],
  CA: [
    { host: 'ratemds.com', source: 'ca_ratemds_registry', label: 'CPSO / RateMDs CA Practitioner' }
  ],
  DE: [
    { host: 'jameda.de', source: 'de_jameda_registry', label: 'Jameda DE Arztverzeichnis' }
  ],
  FR: [
    { host: 'doctolib.fr', source: 'fr_doctolib_registry', label: 'Doctolib FR Praticien' }
  ],
  IE: [
    { host: 'whatclinic.com', source: 'ie_whatclinic_registry', label: 'WhatClinic IE Practitioner' }
  ],
  NZ: [
    { host: 'healthpoint.co.nz', source: 'nz_healthpoint_registry', label: 'Healthpoint NZ Practitioner' }
  ],
  SG: [
    { host: 'healthhub.sg', source: 'sg_healthhub_registry', label: 'HealthHub SG Specialist' }
  ]
};

function decodeBingTarget(rawUrl) {
  try {
    const u = new URL(rawUrl.replace(/&amp;/g, '&'));
    if (u.hostname.includes('bing.com') && u.pathname.startsWith('/ck/')) {
      const encoded = u.searchParams.get('u');
      if (encoded && encoded.startsWith('a1')) {
        return Buffer.from(encoded.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
      }
    }
  } catch (_) {}
  return rawUrl;
}

async function scrapeIntlPractitioners({
  city = 'London',
  category = 'doctors',
  countryCode = 'GB',
  maxResults = 20,
  onLead,
  signal
}) {
  const cc = String(countryCode || 'GB').toUpperCase();
  const sources = REGISTRY_DOMAINS_BY_COUNTRY[cc];
  if (!sources || sources.length === 0 || signal?.aborted) return [];

  const cleanCity = String(city || '').split(',')[0].trim();
  const puritySpec = classifyQuery(category, cc);
  const collected = [];
  const seen = new Set();

  for (const reg of sources) {
    if (signal?.aborted || collected.length >= maxResults) break;
    const q = `site:${reg.host} "${category}" "${cleanCity}"`;
    const urls = [
      `https://www.bing.com/search?q=${encodeURIComponent(q)}&count=15`,
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`
    ];

    try {
      let html = '';
      for (const searchUrl of urls) {
        if (signal?.aborted) break;
        const sidecarBase = (process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '');
        try {
          const sRes = await fetch(`${sidecarBase}/fetch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: searchUrl, timeout: 6, unwrap: true }),
            signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(7500)]) : AbortSignal.timeout(7500)
          });
          if (sRes.ok) {
            const j = await sRes.json();
            if (j?.text && (j.text.includes('b_algo') || j.text.includes('result__a'))) {
              html = j.text;
              break;
            }
          }
        } catch (_) {}
        const res = await fetch(searchUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9'
          },
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5500)]) : AbortSignal.timeout(5500)
        }).catch(() => null);
        if (res && res.ok) {
          const txt = await res.text();
          if (txt && (txt.includes('b_algo') || txt.includes('result__a'))) {
            html = txt;
            break;
          }
        }
      }
      if (!html) continue;
      const blocks = html.includes('b_algo') ? html.split(/<li class="b_algo"[^>]*>/i) : html.split(/result__body/i);
      for (let i = 1; i < blocks.length && collected.length < maxResults; i++) {
        if (signal?.aborted) break;
        const block = blocks[i];
        const linkMatch = block.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!linkMatch) continue;

        const targetUrl = decodeBingTarget(linkMatch[1]);
        if (!targetUrl.includes(reg.host)) continue;

        const rawTitle = linkMatch[2].replace(/<[^>]+>/g, '').replace(/\s*[-|•·].*$/, '').trim();
        if (!rawTitle || rawTitle.length < 4 || /^(?:find|top|best|search|book)\b/i.test(rawTitle)) continue;
        const key = rawTitle.toLowerCase();
        if (seen.has(key)) continue;

        const snippetMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        const snippet = snippetMatch ? snippetMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
        const ph = extractPhonesFromText(snippet, cc);
        const detectedSpec = `${rawTitle} ${snippet} ${targetUrl}`.match(REGISTRY_SPEC_ANCHOR_RE)?.[1] || '';

        const rawLead = {
          name: rawTitle,
          category: detectedSpec ? `${detectedSpec} · Doctors & Medical Practitioners` : 'Doctors & Medical Practitioners',
          matchedSubcategory: detectedSpec || category,
          practitionerTitle: reg.label,
          city: cleanCity,
          locality: cleanCity,
          address: `${cleanCity}, ${cc}`,
          country: cc,
          phone: ph.mobilePhone || ph.landlinePhone || '',
          mobilePhone: ph.mobilePhone || '',
          landlinePhone: ph.landlinePhone || '',
          whatsappLink: ph.whatsappLink || '',
          whatsappAvailable: Boolean(ph.whatsappLink),
          practoUrl: targetUrl.split('?')[0],
          website: '',
          entityType: 'individual',
          source: reg.source,
          verified: true
        };

        const lead = normalizeLead(rawLead, reg.source);
        if (isUnsafeLeadOrUrl(lead) || !passesUniversalPurityGate(lead, puritySpec)) continue;

        seen.add(key);
        collected.push(lead);
        if (typeof onLead === 'function') onLead(lead);
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.warn(`[IntlRegistry:${cc}] Error querying ${reg.host}:`, err?.message || err);
      }
    }
  }

  return collected;
}

module.exports = {
  scrapeIntlPractitioners,
  REGISTRY_DOMAINS_BY_COUNTRY
};
