import React from 'react';
import { ShieldAlert } from 'lucide-react';
import LegalDocumentPage from '@shared/pages/LegalDocumentPage';
import { AUP_SECTIONS } from '@shared/data/legal/aupRefundOptOutData';

export default function AcceptableUse() {
  return (
    <LegalDocumentPage
      title="Acceptable Use, Anti-Spam & Telemarketing Policy"
      seoTitle="Acceptable Use & 5-Country Anti-Spam Rules (TRAI DND, TCPA, PECR, DNCR) | Scraper"
      seoDescription="Strict zero-tolerance ethical red lines and mandatory user outreach compliance across India TRAI TCCCPR/DND, US TCPA/CAN-SPAM, UK PECR/CTPS, Australia Spam Act, and UAE TDRA."
      path="/acceptable-use"
      subtitle="Strict prohibitions against unauthorized access, private data harvesting, or spamming — plus mandatory user outreach & DND compliance across India, US, UK, Australia, and UAE."
      icon={ShieldAlert}
      accentBg="#fffbeb"
      accentColor="#b45309"
      sections={AUP_SECTIONS}
    />
  );
}
