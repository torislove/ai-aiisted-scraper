/**
 * shared/data/legal/termsData.js
 * Comprehensive Terms of Service & 5-Country Statutory Framework (IN, US, GB, AU, AE).
 * Effective Version: 2026-12.
 */

export const LEGAL_VERSION = '2026-12';
export const LEGAL_EFFECTIVE_DATE = 'December 7, 2026';

export const OPERATOR_DETAILS = {
  brand: 'Scraper',
  operatorName: 'Scraper (operated by Kadiyala Manoj)',
  jurisdictionCountry: 'India',
  jurisdictionCity: 'Hyderabad, Telangana, India',
  grievanceOfficer: 'Grievance & Data Protection Officer — Scraper Compliance Desk',
  supportEmail: 'support@scraper.co.in',
  billingEmail: 'billing@scraper.co.in',
  legalEmail: 'legal@scraper.co.in',
  privacyEmail: 'privacy@scraper.co.in',
  dmcaEmail: 'dmca@scraper.co.in',
  websiteUrl: 'https://scraper.co.in',
  supportHours: 'Monday – Saturday, 09:30 – 19:00 IST (UTC+05:30)',
  slaSupport: 'Within 24 business hours',
  slaPrivacyDelist: 'Within 48 hours of verified request'
};

export const TERMS_SECTIONS = [
  {
    id: 'acceptance',
    heading: '1. Binding Agreement, Eligibility & Commercial B2B Scope',
    paragraphs: [
      'By creating an account, signing in, installing our browser accelerator extension, calling our Developer API, or accessing Scraper ("Platform", "we", "us", "our"), you ("User", "Customer", "you") confirm that you are at least 18 years old, have legal authority to bind yourself or your business entity, and agree to be legally bound by these Terms of Service ("Terms"), our Privacy Policy, Acceptable Use & Anti-Spam Policy, Refund & Cancellation Policy, and Data Processing Addendum ("DPA").',
      'Scraper is strictly a Business-to-Business (B2B) commercial software and technical automation utility designed for lawful commercial market research, directory discovery, and business contact indexing. Under the Indian Consumer Protection Act, 2019 (Section 2(7)) and equivalent B2B commercial frameworks in the US, UK, Australia, and UAE, use of Scraper for business/commercial purposes is governed as a commercial B2B contract.'
    ]
  },
  {
    id: 'neutral-utility',
    heading: '2. Platform Nature: Neutral Technical Utility & Public Open-Web Only',
    paragraphs: [
      'Scraper operates strictly as an automated, user-directed technical data discovery and structuring utility. All extraction workflows execute solely at your direction on publicly accessible, unauthenticated ("logged-out") commercial information voluntarily published by businesses on the open web.',
      'Scraper NEVER bypasses authentication walls, logins, passwords, paywalls, CAPTCHAs, private messaging systems, or non-public personal accounts, and does not store third-party social media login credentials or execute private social interactions.'
    ],
    bullets: [
      '100% Logged-Out Public Discovery: Only open, unauthenticated commercial records (business names, registered addresses, public phones/emails, official websites, public ratings, and public business social handles) are indexed.',
      'No Unauthorized Access: Built-in concurrency caps, pacing guards, and SSRF/private-network shields enforce responsible network behavior.',
      'Independent Verification Required: Public listings change continuously; Scraper does not independently guarantee the current accuracy, deliverability, or regulatory clearance of any discovered business record.'
    ]
  },
  {
    id: 'five-country-statutes',
    heading: '3. Five-Country Statutory Compliance Framework (India, US, UK, Australia & UAE)',
    paragraphs: [
      'Scraper is engineered around established public-data boundaries across all five active sovereign markets. You acknowledge and agree to obey every applicable statute in both your operating jurisdiction and the target market of your search:'
    ],
    bullets: [
      'India (Primary Jurisdiction): Digital Personal Data Protection Act, 2023 (DPDP Act — specifically Section 3(c)(ii) exemption for data voluntarily made publicly available); Information Technology Act, 2000 (Sections 43, 43A, 66, 72A, and Section 79 Intermediary Safe Harbor) & IT (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021; TRAI TCCCPR, 2018 (DLT & NCPR/DND rules); Indian Copyright Act, 1957 (Section 13 originality standard); Indian Contract Act, 1872.',
      'United States (US): Computer Fraud and Abuse Act (CFAA, 18 U.S.C. § 1030 — aligned with settled open-web logged-off public access precedent including hiQ Labs v. LinkedIn and Meta Platforms v. Bright Data); U.S. Copyright Act & Feist Publications v. Rural Telephone doctrine (factual commercial listings are not copyrightable); DMCA Safe Harbor (17 U.S.C. § 512); CCPA/CPRA & state privacy laws; CAN-SPAM Act & TCPA (47 U.S.C. § 227).',
      'United Kingdom (GB): UK GDPR & Data Protection Act 2018 (Article 6(1)(f) Legitimate Interest for B2B commercial discovery, Article 14 transparency, Article 21 right to object, Article 28 DPA); Computer Misuse Act 1990 (strict zero-unauthorized-access rule); PECR 2003 & TPS/CTPS registers; Copyright, Designs and Patents Act 1988 & Database Regulations 1997.',
      'Australia (AU): Privacy Act 1988 (Cth) & Australian Privacy Principles (APPs 1–13); Spam Act 2003 (Cth); Do Not Call Register Act 2006 (Cth); Australian Consumer Law (Competition and Consumer Act 2010, B2B commercial limits).',
      'United Arab Emirates (AE): UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data (PDPL); UAE Federal Decree-Law No. 34 of 2021 on Combatting Rumors and Cybercrimes; TDRA Unsolicited Electronic Communications Regulation & UAE Cabinet Resolution No. 56 of 2024 on Telemarketing & DNCR.'
    ]
  },
  {
    id: 'controller-processor',
    heading: '4. Strict Role Separation: Scraper = Data Processor · User = Sole Data Controller / Fiduciary',
    paragraphs: [
      'Under the India DPDP Act 2023, UK/EU GDPR (Article 28), California CCPA/CPRA, Australia Privacy Act 1988, and UAE PDPL, Scraper acts exclusively as a neutral Data Processor / Service Provider executing automated extraction at your instruction.',
      'You (the Customer) act exclusively as the Data Controller / Data Fiduciary. You bear 100% legal, regulatory, and financial responsibility for: (a) establishing a lawful basis for every search, export, CRM sync, and outreach campaign; (b) scrubbing numbers against India TRAI NCPR/DND, US FTC DNC, UK TPS/CTPS, Australia DNCR, and UAE DNCR before calling or messaging; (c) registering Indian DLT headers/templates before commercial SMS/voice traffic; and (d) honoring every opt-out or erasure request immediately.'
    ]
  },
  {
    id: 'ip-dmca',
    heading: '5. Intellectual Property, Public Facts & Takedown Safe Harbor',
    paragraphs: [
      'Scraper owns all rights, title, and interest in its software, UI, APIs, zone topologies, and branding. Exported outputs contain factual commercial business contact metadata (names, addresses, public phone numbers, URLs). You may not use Scraper to systematically copy, republish, or redistribute copyrighted creative photographs, editorial descriptions, proprietary review bodies, or trademarked media owned by third parties.',
      'If any rights holder or platform submits a valid notice under Section 79 of the Indian IT Act, 2000 or 17 U.S.C. § 512 (DMCA) regarding hosted share links (contacts.scraper.co.in) or cached directories, we will remove or disable access expeditiously via our Opt-Out & DMCA process (/opt-out).'
    ]
  },
  {
    id: 'quotas-payments',
    heading: '6. Quotas, Fair Use, Subscriptions & Third-Party Payment Gateways',
    paragraphs: [
      'Free Starter accounts receive strictly metered trial quotas (5 Client city scrapes + 1 Master scrape). Creating duplicate accounts, spoofing device fingerprints, or sharing credentials to bypass quotas results in permanent suspension.',
      'All paid subscriptions, time passes, scrape packs, and API plans are processed strictly through PCI-DSS compliant third-party gateways (Razorpay for India INR/UPI/Cards; Stripe for US/GB/AU/AE/Global). Scraper never stores credit card numbers, CVVs, or UPI PINs. Paid tiers activate solely upon cryptographic server-side signature/webhook verification. See our Refund & Cancellation Policy (/refund-policy) for billing and cancellation terms.'
    ]
  },
  {
    id: 'warranty-disclaimer',
    heading: '7. Disclaimer of Warranties ("AS IS" & "AS AVAILABLE")',
    paragraphs: [
      'TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW IN INDIA, THE UNITED STATES, THE UNITED KINGDOM, AUSTRALIA, AND THE UAE, SCRAPER AND ALL EXTRACTED DATA, APIS, EXTENSIONS, AND INTEGRATIONS ARE PROVIDED STRICTLY "AS IS" AND "AS AVAILABLE" WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, NON-INFRINGEMENT, COMPLETENESS, ACCURACY, DND CLEARANCE, OR UNINTERRUPTED AVAILABILITY.',
      'Third-party public websites and search indices may alter layouts, throttle datacenter IPs, or restrict availability at any time without notice; Scraper does not guarantee uninterrupted access to any third-party source.'
    ]
  },
  {
    id: 'liability-cap',
    heading: '8. Strict Limitation of Liability & Monetary Cap',
    paragraphs: [
      'TO THE MAXIMUM EXTENT PERMITTED BY LAW, IN NO EVENT SHALL SCRAPER, ITS OPERATOR, FOUNDER, AFFILIATES, OR CONTRACTORS BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY, OR PUNITIVE DAMAGES, LOSS OF PROFITS, LOSS OF DATA, BUSINESS INTERRUPTION, REGULATORY FINES (INCLUDING TRAI, TCPA, GDPR, DPDP, ACMA, OR TDRA PENALTIES), OR THIRD-PARTY CLAIMS ARISING OUT OF OR RELATED TO YOUR USE OF THE PLATFORM OR ANY OUTREACH CONDUCTED USING EXPORTED DATA.',
      'SCRAPER\'S MAXIMUM AGGREGATE LIABILITY FOR ALL CLAIMS COMBINED SHALL NOT EXCEED THE TOTAL SUBSCRIPTION FEES ACTUALLY PAID BY YOU TO SCRAPER IN THE THREE (3) MONTHS IMMEDIATELY PRECEDING THE EVENT GIVING RISE TO THE CLAIM, OR ₹5,000 INR (USD $100) IF YOU ARE ON A FREE PLAN. WHERE AUSTRALIAN CONSUMER LAW OR MANDATORY STATUTES RESTRICT EXCLUSIONS, LIABILITY IS LIMITED TO RE-SUPPLYING THE SOFTWARE SERVICE OR REFUNDING THE APPLICABLE FEE.'
    ]
  },
  {
    id: 'indemnification',
    heading: '9. Full User Indemnification (Indian Contract Act Section 124 & Global)',
    paragraphs: [
      'You agree to defend, indemnify, and hold completely harmless Scraper, its founder/operator (Kadiyala Manoj), employees, and infrastructure partners from and against any and all claims, legal notices, cease-and-desist demands, regulatory investigations, statutory penalties, damages, losses, and reasonable legal fees arising out of or connected with: (a) your search queries, exports, public share links, or CRM pushes; (b) any cold calling, SMS, WhatsApp, or email campaign violating TRAI TCCCPR/DND, US TCPA/CAN-SPAM, UK PECR/CTPS, Australia Spam Act/DNCR, or UAE TDRA regulations; (c) your breach of these Terms or Acceptable Use Policy; or (d) any claim that your use infringed third-party intellectual property, contract, or privacy rights.'
    ]
  },
  {
    id: 'termination-law',
    heading: '10. Suspension, Governing Law, Arbitration & Severability',
    paragraphs: [
      'We reserve the right to suspend or terminate any account, API key, or public share link immediately without prior notice if we detect abusive traffic, anti-spam violations, quota evasion, or upon receipt of a lawful regulatory/takedown notice.',
      'Governing Law & Dispute Resolution: These Terms are governed by and construed in accordance with the laws of India, without regard to conflict-of-law rules. Any dispute arising out of or in connection with these Terms shall first be attempted to be resolved amicably within 30 days via written notice to legal@scraper.co.in, failing which it shall be referred to binding arbitration by a sole arbitrator in accordance with the Indian Arbitration and Conciliation Act, 1996, seated in Hyderabad, Telangana, India, in English. Subject to arbitration, the courts of Hyderabad, Telangana, India shall have exclusive jurisdiction. If any provision is held invalid, all remaining provisions remain in full force.'
    ]
  }
];
