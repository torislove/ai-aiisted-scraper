import React from 'react';
import { FileCheck2 } from 'lucide-react';
import LegalDocumentPage from '@shared/pages/LegalDocumentPage';
import { DPA_SECTIONS } from '@shared/data/legal/privacyDpaData';

export default function Dpa() {
  return (
    <LegalDocumentPage
      title="Data Processing Addendum (DPA)"
      seoTitle="Data Processing Addendum (India DPDP, UK/EU GDPR Art. 28, CCPA, UAE PDPL) | Scraper"
      seoDescription="B2B Data Controller / Data Fiduciary and Data Processor terms for Scraper workspaces, API keys, CRM integrations, tenant isolation, and cross-border transfers."
      path="/dpa"
      subtitle="Standard B2B Data Fiduciary / Data Controller and Data Processor terms under India DPDP Act 2023, UK/EU GDPR Article 28, California CCPA/CPRA, Australia APPs, and UAE PDPL."
      icon={FileCheck2}
      accentBg="#f1f5f9"
      accentColor="#0f172a"
      sections={DPA_SECTIONS}
    />
  );
}
