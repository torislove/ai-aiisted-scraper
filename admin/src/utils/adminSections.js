import { LayoutDashboard, Globe2, Users, Database } from 'lucide-react';

export const ADMIN_SECTIONS = [
  { id: 'overview', label: 'Overview', hint: 'Fleet health & live sweeps', icon: LayoutDashboard },
  { id: 'countries', label: 'Markets', hint: '5 sovereign countries', icon: Globe2 },
  { id: 'clients', label: 'Clients', hint: 'Accounts & plans', icon: Users },
  { id: 'vault', label: 'Data Vault', hint: 'Leads & exports', icon: Database }
];

export function adminSectionEl(id) {
  return document.getElementById(`admin-${id}`);
}

export function scrollToAdminSection(id) {
  const el = adminSectionEl(id);
  if (!el) return;
  const scroller = document.getElementById('admin-scroll');
  if (scroller && typeof scroller.scrollTo === 'function') {
    const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 64;
    scroller.scrollTo({ top, behavior: 'smooth' });
  } else {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

export function announceAdminSection(id) {
  window.dispatchEvent(new CustomEvent('admin:active-section', { detail: id }));
}
