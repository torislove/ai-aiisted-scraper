import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, X } from 'lucide-react';
import './cockpitGuide.css';

const GUIDE_SEEN_KEY = 'scraper.cockpit.guide.seen.v1';
const GUIDE_STEPS = [
  { target: 'new-search', title: 'Start from Search', body: 'New Search opens the Search landing page. Choose a business category, country, and city there, then start a run. The cockpit is where you monitor and review the saved results.' },
  { target: 'target-limit', title: 'Choose the run limit', body: 'Auto-stop: Complete searches the configured zones. A numbered limit stops when that many leads are reached, so some zones may remain. Change this before starting a run.' },
  { target: 'run-actions', title: 'Actions while a run is active', body: 'Stop Sweep appears here only while a run is active. It pauses the run and saves its progress; Resume becomes available for unfinished work. Export and sharing actions remain available for saved leads.' },
  { target: 'zone-status', title: 'Read zone progress', body: 'This panel shows the run state and completed zones. A zone is one geographic part of the selected coverage. Finishing all configured zones does not prove every business in a city was found.' },
  { target: 'zone-details', title: 'Open run details', body: 'Details expands the current stage, recent zones, timing, and other run information. When a run is paused before all zones finish, Resume appears beside this control.' },
  { target: 'lead-metrics', title: 'Show contact totals', body: 'Show lead metrics reveals counts for leads, phone contacts, WhatsApp-ready mobiles, emails, and websites. These are counts of saved records, not an accuracy score.' },
  { target: 'lead-results', title: 'Filter and inspect leads', body: 'Use the filters above the table to narrow the visible rows, then choose Inspect for a business dossier. “Search group” is the category you searched; the business category comes from the lead data.' },
  { target: 'folders', title: 'Open saved Folders', body: 'Folders contains saved runs and their leads. Load a folder to restore its results, review its counts, or export the saved list. New Search does not delete these folders.' },
  { target: 'sheets', title: 'Use Sheets and CSV', body: 'Sheets controls whether an exported CSV can open in Google Sheets. Export CSV downloads the current filtered lead view using the CRM column layout.' },
  { target: 'publish', title: 'Share a private contacts page', body: 'Publish Page creates a contacts.scraper.co.in link for selected leads. Enter invited account emails; only the owner and those signed-in email addresses can open it. The public directory stays off.' },
  { target: 'share', title: 'Manage shared pages', body: 'Share opens the sharing workspace. Review your invited pages, copy links, set expiry or a PIN, and revoke access when the page is no longer needed.' },
  { target: 'api', title: 'Connect a developer app', body: 'API opens the developer documentation and key controls. Create and scope an API key there, then follow the examples and limits shown for supported operations.' },
  { target: 'crm', title: 'Connect a CRM', body: 'CRM opens the integrations workspace for sending saved leads into a supported workflow. Check field mapping and permissions before enabling a connection.' }
];

function wasSeen() {
  try { return localStorage.getItem(GUIDE_SEEN_KEY) === '1'; } catch (_) { return false; }
}

export default function CockpitGuide() {
  const [open, setOpen] = useState(() => !wasSeen());
  const [step, setStep] = useState(0);
  const current = GUIDE_STEPS[step];

  useEffect(() => {
    if (!open || !current?.target) return undefined;
    const target = document.querySelector(`[data-guide-target="${current.target}"]`);
    if (!target) return undefined;
    target.setAttribute('data-guide-highlight', 'true');
    return () => target.removeAttribute('data-guide-highlight');
  }, [open, current]);

  const close = () => {
    setOpen(false);
    try { localStorage.setItem(GUIDE_SEEN_KEY, '1'); } catch (_) { /* guide can still be dismissed for this visit */ }
  };

  return (
    <section style={{ position: 'fixed', top: 76, right: 16, width: 'min(460px, calc(100vw - 32px))', zIndex: 80, display: 'flex', justifyContent: 'flex-end' }} aria-label="Cockpit guide">
      <style>{`[data-guide-highlight="true"]{position:relative!important;z-index:21!important;outline:3px solid #f59e0b!important;outline-offset:4px!important;box-shadow:0 0 0 8px rgba(245,158,11,.18)!important;border-radius:10px!important}`}</style>
      {!open ? (
        <button type="button" onClick={() => { setStep(0); setOpen(true); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 30, padding: '0 10px', border: '1px solid #dbe2ea', borderRadius: 999, background: '#fff', color: '#334155', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>
          <BookOpen size={13} /> How this works
        </button>
      ) : (
        <div style={{ width: '100%', overflow: 'hidden', border: '1px solid #dbe2ea', borderRadius: 16, background: 'linear-gradient(150deg, #fff 30%, #f8fafc)', boxShadow: '0 20px 48px -25px rgba(15,23,42,.45), inset 0 1px #fff' }}>
            <div key={step} className="scraper-cockpit-guide-step" aria-live="polite">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div style={{ fontSize: 10, letterSpacing: '.08em', fontWeight: 800, color: '#b45309' }}>COCKPIT TOUR {step + 1} / {GUIDE_STEPS.length}</div>
                <button type="button" onClick={close} aria-label="Skip cockpit tour" title="Skip tour" style={{ border: 0, borderRadius: 7, padding: '4px 7px', background: '#f1f5f9', color: '#475569', fontSize: 10.5, fontWeight: 700, cursor: 'pointer' }}>Skip</button>
              </div>
              <h3 style={{ margin: '5px 0 3px', fontSize: 14, color: '#0f172a' }}>{current.title}</h3>
              <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: '#475569' }}>{current.body}</p>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                <div style={{ display: 'flex', gap: 4 }} aria-hidden="true">{GUIDE_STEPS.map((item, index) => <span key={item.target} style={{ width: 10, height: 3, borderRadius: 4, background: index === step ? '#d97706' : '#e2e8f0' }} />)}</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" onClick={() => setStep((n) => Math.max(0, n - 1))} disabled={step === 0} aria-label="Previous guide step" style={{ display: 'grid', placeItems: 'center', width: 28, height: 28, border: '1px solid #e2e8f0', borderRadius: 7, background: '#fff', color: '#334155', cursor: step === 0 ? 'default' : 'pointer', opacity: step === 0 ? .45 : 1 }}><ChevronLeft size={15} /></button>
                  <button type="button" onClick={() => step === GUIDE_STEPS.length - 1 ? close() : setStep((n) => n + 1)} aria-label={step === GUIDE_STEPS.length - 1 ? 'Finish guide' : 'Next guide step'} style={{ display: 'grid', placeItems: 'center', width: 28, height: 28, border: 0, borderRadius: 7, background: '#0f172a', color: '#fff', cursor: 'pointer' }}>{step === GUIDE_STEPS.length - 1 ? <X size={14} /> : <ChevronRight size={15} />}</button>
                </div>
              </div>
            </div>
        </div>
      )}
    </section>
  );
}
