/**
 * shared/data/legal/privacyDpaData.js
 * Global 5-Country Privacy Policy & Data Processing Addendum (IN, US, GB, AU, AE).
 */

export const PRIVACY_SECTIONS = [
  {
    id: 'scope-public-data',
    heading: '1. Categories of Information Processed (Zero Private or Sensitive Data)',
    paragraphs: [
      'Scraper processes two strictly separated categories of information: (A) Account & Billing Metadata provided directly by our subscribers, and (B) Publicly Available Commercial Business Data indexed on demand at a subscriber\'s direction.',
      'Under Section 3(c)(ii) of India\'s Digital Personal Data Protection Act, 2023 (DPDP Act), commercial business contact data voluntarily made publicly available on open maps, official business websites, and public directories is processed strictly for B2B commercial discovery.'
    ],
    bullets: [
      'Subscriber Account Data: Name, work email, hashed password (scrypt/salted — never plain text), company name, consent audit timestamps (termsAcceptedAt, termsAcceptedVersion, IP, user-agent), and subscription tier metadata.',
      'Public Commercial Business Data: Publicly listed enterprise names, physical addresses, postal codes, geo-coordinates, business telephone/mobile numbers, corporate domains, public business email addresses, public ratings, and public business social handles.',
      'Zero Sensitive Personal Data (SPDI): Scraper NEVER collects payment card numbers/CVVs/UPI PINs (handled exclusively by Razorpay/Stripe), Aadhaar/PAN/SSN/passport numbers, medical/biometric records, private consumer communications, or logged-in account passwords.'
    ]
  },
  {
    id: 'five-country-privacy',
    heading: '2. Statutory Privacy Disclosures Across All 5 Sovereign Markets',
    paragraphs: [
      'We maintain transparent statutory disclosures aligned with the privacy statutes of every active market:'
    ],
    bullets: [
      'India (DPDP Act, 2023 & IT Act, 2000 Section 43A / IT Rules 2021): Subscribers act as Data Fiduciaries for exported leads; Scraper acts as Data Processor. Public business data relies on Section 3(c)(ii) (publicly made-available data). Any Data Principal or business owner may contact our Grievance Officer at privacy@scraper.co.in for correction, erasure, or delisting within 48 hours.',
      'United States (California CCPA/CPRA, VCDPA, CPA, CTDPA, TDPSA): Scraper does NOT sell or share subscriber personal information for cross-context behavioral advertising. Residents may exercise Rights to Know, Correct, Delete, and Opt-Out via privacy@scraper.co.in or /opt-out without discrimination.',
      'United Kingdom & EEA (UK GDPR / EU GDPR & Data Protection Act 2018): Account processing relies on Article 6(1)(b) (Contract); B2B public directory discovery relies on Article 6(1)(f) (Legitimate Interest) with Article 14 source transparency and immediate Article 21 Right to Object / Erasure (Article 17).',
      'Australia (Privacy Act 1988 (Cth) & APPs 1–13): Commercial business records are handled in line with APPs 1, 5, 11 (security), and 12–13 (access/correction). Under APP 8, cloud infrastructure may operate in international hosting regions (US/EU/India) with TLS encryption.',
      'United Arab Emirates (UAE Federal Decree-Law No. 45 of 2021 — PDPL): Public business contact indexing is restricted to B2B commercial use under controller/processor safeguards; data subjects may request correction, restriction, or erasure via privacy@scraper.co.in.'
    ]
  },
  {
    id: 'browser-ram-local',
    heading: '3. Local Browser Storage, Extension Privacy & Zero Tracking of Queries',
    paragraphs: [
      'When using the Scraper Client Cockpit, browser Web Workers, or the optional Browser Accelerator Extension, local caching and UI filters operate in your device\'s browser memory/IndexedDB. The optional extension executes only signed, logged-out public HTTP requests (`credentials: "omit"`) and never reads your personal browsing history, cookies, banking tabs, or logged-in sessions.',
      'We do not sell, rent, or auction your search history, exported lead folders, or CRM credentials to other customers or third-party data brokers. All user folders and scrapes are strictly tenant-isolated per account.'
    ]
  },
  {
    id: 'security-retention',
    heading: '4. Security Controls, Sub-Processors & Data Retention',
    paragraphs: [
      'All network traffic uses HTTPS/TLS encryption, authentication sessions use HMAC-SHA256 signed tokens with HttpOnly secure cookies, and API/CRM webhooks support HMAC-SHA256 payload signatures.',
      'Key Infrastructure Sub-Processors: Firebase Authentication / Hosting (Google Cloud), Railway (application hosting), Razorpay (India payments), and Stripe (international payments). Account records are retained while your workspace is active and deleted upon verified account deletion request, except minimal billing/tax/consent audit logs required by law.'
    ]
  },
  {
    id: 'grievance-optout',
    heading: '5. Grievance Officer, Opt-Out & 48-Hour Delisting Rights',
    paragraphs: [
      'In compliance with Rule 3(2) of India\'s IT (Intermediary Guidelines) Rules, 2021, the India DPDP Act, 2023, UK/EU GDPR, CCPA/CPRA, AU APPs, and UAE PDPL, any business owner or individual may request immediate suppression or removal of their contact details from our public share directories or temporary session storage.',
      'Email privacy@scraper.co.in or submit a request via /opt-out with the business name, URL/phone number, and proof of affiliation. Verified delisting requests are acknowledged within 24 hours and completed within 48 hours.'
    ]
  }
];

export const DPA_SECTIONS = [
  {
    id: 'dpa-roles',
    heading: '1. Scope & Roles (Data Controller / Data Fiduciary vs. Data Processor)',
    paragraphs: [
      'This Data Processing Addendum ("DPA") forms an integral part of Scraper\'s Terms of Service and applies whenever Customer uses Scraper to process commercial contact data subject to the India DPDP Act 2023, UK GDPR / EU GDPR (Article 28), California CCPA/CPRA (Service Provider terms), Australia Privacy Act 1988, or UAE PDPL.',
      'Customer is the sole Data Controller (or Data Fiduciary under India DPDP Act / Business under CCPA). Scraper acts strictly as a Data Processor (or Service Provider) processing data exclusively on documented instructions submitted through Customer\'s workspace, API keys, or CRM sync settings.'
    ]
  },
  {
    id: 'dpa-processor-duties',
    heading: '2. Processor Commitments & Technical Safeguards',
    paragraphs: [
      'Scraper commits to process Customer workspace data solely to deliver the requested software functionality and never to sell, retain, or use Customer\'s private workspace exports for unrelated commercial purposes.'
    ],
    bullets: [
      'Strict Tenant Isolation: Every lead folder, share link, API key, and CRM connector is isolated by authenticated ownerUserId.',
      'Confidentiality & Security: Access to production infrastructure is restricted to authorized administrators using encrypted credentials and TLS transport.',
      'No Unauthorized Sub-Processing: Scraper uses only vetted cloud/payment infrastructure providers (Google Firebase, Railway, Razorpay, Stripe) bound by industry-standard security obligations.',
      'Assistance with Data Subject Requests: Upon written notice from Customer or directly from a Data Principal/Subject via /opt-out, Scraper deletes matching records from public share links and workspace storage within 48 hours.',
      'Incident Notification: In the event of a confirmed personal data breach affecting Customer account data, Scraper will notify affected Customers without undue delay (and within 72 hours where required by UK/EU GDPR or DPDP rules).'
    ]
  },
  {
    id: 'dpa-controller-duties',
    heading: '3. Customer (Controller / Fiduciary) Legal Obligations',
    paragraphs: [
      'Customer warrants and represents that before initiating any scrape, export, public share, or outreach campaign, Customer has verified its lawful basis (such as Legitimate Interest under UK/EU GDPR Art. 6(1)(f) or public commercial B2B rules under India DPDP Act Sec. 3(c)(ii)), provided any legally required first-contact privacy notice (such as GDPR Art. 14), and completed mandatory DND/DNCR/TPS/DLT compliance checks.'
    ]
  },
  {
    id: 'dpa-transfers',
    heading: '4. Cross-Border Transfers & Deletion on Termination',
    paragraphs: [
      'Where processing involves cross-border transfers across India, the United States, the United Kingdom, Australia, or the UAE, transfers are protected by TLS encryption, strict tenant isolation, and Standard Contractual Clauses (SCCs) / UK IDTA / UAE PDPL transfer safeguards where applicable. Upon account termination or written deletion request to privacy@scraper.co.in, Scraper purges Customer folders and lead records from active storage within 30 days.'
    ]
  }
];
