import React from 'react';
import { ArrowRight, FolderOpen, MapPinned, Search, Send, X } from 'lucide-react';
import HeroBrandLockup from '../ui/HeroBrandLockup';

export default function SearchWorkflowGuide({ dialogRef, isMaster }) {
  const steps = [
    [Search, 'Choose what and where', isMaster ? 'Enter a business category and a supported territory, such as a district or state.' : 'Enter a business category and a city or town. Review the suggested location before starting.'],
    [MapPinned, 'Watch the search', 'The Command Center shows which configured zones are finished and which are still running. Zone progress measures coverage of the search plan.'],
    [FolderOpen, 'Review saved leads', 'Open the run from Saved Leads. Review the reported business category and source, filter the results, then export the contacts you need.'],
    [Send, 'Use the results', 'Share an invited contact page, send a folder to a CRM destination you choose, or work with jobs in the developer API.']
  ];
  return (
    <dialog ref={dialogRef} className="scraper-search-guide" aria-labelledby="search-workflow-title">
      <header>
        <HeroBrandLockup compact />
        <button type="button" onClick={() => dialogRef.current.close()} aria-label="Close search guide"><X size={20} /></button>
      </header>
      <h2 id="search-workflow-title">How a search works</h2>
      <ol>{steps.map(([Icon, title, copy]) => (
        <li key={title}><Icon size={21} /><div><strong>{title}</strong><p>{copy}</p></div></li>
      ))}</ol>
      <button type="button" className="scraper-search-guide__action" onClick={() => {
        dialogRef.current.close();
        window.dispatchEvent(new Event('scraper:focus-search'));
      }}>Go to Search <ArrowRight size={16} /></button>
    </dialog>
  );
}
