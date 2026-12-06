import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Code2, CreditCard, FolderOpen, Globe2, Plug, Puzzle, Share2, Sparkles, X } from 'lucide-react';

const PRIMARY = [
  { to: '/folders', label: 'Saved leads', description: 'Review finished and running searches, then export contacts.', icon: FolderOpen },
  { to: '/share', label: 'Share contacts', description: 'Create a private contacts page for invited users.', icon: Share2 },
  { to: '/crm', label: 'Connect a CRM', description: 'Save a destination, test it, and send a folder.', icon: Plug },
  { to: '/api-docs', label: 'Build with the API', description: 'Create one key and open a live endpoint guide.', icon: Code2 }
];

const MORE = [
  { to: '/pricing', label: 'Plans and credits', description: 'See limits and choose a plan.', icon: CreditCard },
  { to: '/extensions', label: 'Browser extension', description: 'Connect a supported browser.', icon: Puzzle },
  { to: '/why-us', label: 'How Scraper works', description: 'Understand coverage and the editions.', icon: Sparkles },
  { to: '/contacts', label: 'Contacts portal', description: 'Open the contacts page directory.', icon: Globe2 }
];

export default function LandingWorkspaceActions({ onOpenOverview }) {
  const moreDialog = useRef(null);
  return <div className="landing-actions">
    <div className="landing-actions__heading"><span>After your search</span><div><button type="button" onClick={onOpenOverview} aria-haspopup="dialog">How it works <ArrowRight size={13}/></button><button type="button" onClick={() => moreDialog.current.showModal()} aria-haspopup="dialog">More tools <ArrowRight size={13}/></button></div></div>
    <div className="landing-actions__grid" aria-label="Workspace actions">{PRIMARY.map(({ to, label, description, icon: Icon }) => <Link to={to} className="landing-actions__card" key={to}><span className="landing-actions__icon"><Icon size={19}/></span><span className="landing-actions__copy"><strong>{label}</strong><small>{description}</small></span><ArrowRight className="landing-actions__arrow" size={16}/></Link>)}</div>
    <dialog className="landing-actions__dialog" ref={moreDialog} aria-label="More Scraper tools">
      <header><strong>Explore Scraper</strong><button type="button" onClick={() => moreDialog.current.close()} aria-label="Close more tools"><X size={18}/></button></header>
      <div>{MORE.map(({ to, label, description, icon: Icon }) => <Link to={to} key={to} onClick={() => moreDialog.current.close()}><Icon size={18}/><span><strong>{label}</strong><small>{description}</small></span><ArrowRight size={15}/></Link>)}</div>
    </dialog>
  </div>;
}
