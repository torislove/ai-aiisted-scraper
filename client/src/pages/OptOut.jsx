import React from 'react';
import { Trash2 } from 'lucide-react';
import LegalDocumentPage from '@shared/pages/LegalDocumentPage';
import { OPTOUT_SECTIONS } from '@shared/data/legal/aupRefundOptOutData';

export default function OptOut() {
  return (
    <LegalDocumentPage
      title="Data Removal, Opt-Out & DMCA Takedown"
      seoTitle="Opt-Out, Business Delisting & DMCA Takedown (48-Hour SLA) | Scraper"
      seoDescription="Request 48-hour removal/delisting of public business contact details or submit a DMCA (17 U.S.C. § 512) / India IT Act Section 79 notice to Scraper."
      path="/opt-out"
      subtitle="Fast 48-hour business listing delisting, Data Principal / Data Subject opt-out, India IT Rules Grievance Officer contact, and DMCA / Section 79 takedown procedure."
      icon={Trash2}
      accentBg="#fef2f2"
      accentColor="#b91c1c"
      sections={OPTOUT_SECTIONS}
    />
  );
}
