import React, { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import LandingNavbar from './LandingNavbar';
import LegalFooter from '@shared/landing/LegalFooter';
import AdminSitePopupHost from '@shared/popups/AdminSitePopupHost';
import MobileBottomNav from '@shared/mobile/MobileBottomNav';

export default function LandingLayout({ children }) {
  const location = useLocation();

  useEffect(() => {
    if (location.hash) {
      const id = location.hash.replace('#', '');
      const el = document.getElementById(id);
      if (el) {
        setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40);
      }
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [location.pathname, location.hash]);

  return (
    <div className="lp-landing-classic" style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', position: 'relative' }}>
      <LandingNavbar />
      <main id="main-content" style={{ flex: 1, width: '100%' }}>
        {children || <Outlet />}
      </main>
      <LegalFooter isMaster={false} />
      <MobileBottomNav mode="landing" />
      <AdminSitePopupHost isMaster={false} />
    </div>
  );
}
