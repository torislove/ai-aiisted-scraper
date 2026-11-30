import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, ArrowUp, ChevronRight } from 'lucide-react';
import AdminOverview from './AdminOverview';
import AdminCountries from './AdminCountries';
import AdminClients from './AdminClients';
import AdminDataVault from './AdminDataVault';
import { ADMIN_SECTIONS, announceAdminSection, scrollToAdminSection } from '../utils/adminSections';

const VIEWS = {
  overview: AdminOverview,
  countries: AdminCountries,
  clients: AdminClients,
  vault: AdminDataVault
};

export default function AdminSinglePage() {
  const [active, setActive] = useState('overview');
  const [progress, setProgress] = useState(0);
  const [showTop, setShowTop] = useState(false);

  useEffect(() => {
    const scroller = document.getElementById('admin-scroll');
    const onScroll = () => {
      const host = scroller || document.documentElement;
      const anchor = (scroller ? scroller.getBoundingClientRect().top : 0) + 140;
      let current = ADMIN_SECTIONS[0].id;
      for (const section of ADMIN_SECTIONS) {
        const el = document.getElementById(`admin-${section.id}`);
        if (el && el.getBoundingClientRect().top <= anchor) current = section.id;
      }
      setActive(current);
      announceAdminSection(current);
      const max = host.scrollHeight - host.clientHeight;
      const top = scroller ? scroller.scrollTop : window.scrollY;
      setProgress(max > 0 ? Math.min(1, top / max) : 0);
      setShowTop(top > 480);
    };
    const target = scroller || window;
    target.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => target.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="adm-single">
      <div className="adm-single__bar">
        <div className="adm-single__bar-inner">
          <span className="adm-single__bar-title"><Sparkles size={13} /> Admin console</span>
          <nav className="adm-jump" aria-label="Admin sections">
            {ADMIN_SECTIONS.map((section, index) => {
              const Icon = section.icon;
              return (
                <button
                  key={section.id}
                  type="button"
                  className={`adm-jump__item${active === section.id ? ' is-active' : ''}`}
                  onClick={() => scrollToAdminSection(section.id)}
                  aria-current={active === section.id ? 'true' : undefined}
                >
                  <Icon size={13} />
                  <span>{section.label}</span>
                  <i>{String(index + 1).padStart(2, '0')}</i>
                </button>
              );
            })}
          </nav>
        </div>
        <div className="adm-single__progress" aria-hidden="true">
          <span style={{ transform: `scaleX(${progress})` }} />
        </div>
      </div>

      <header className="adm-single__hero">
        <span className="adm-single__eyebrow"><Sparkles size={12} /> Sovereign operations</span>
        <div className="adm-single__title">Everything important, on one page.</div>
        <p>Markets, client accounts, live sweeps and the data vault. Scroll straight through or jump to a section.</p>
        <div className="adm-single__cards">
          {ADMIN_SECTIONS.map((section) => {
            const Icon = section.icon;
            return (
              <button
                key={section.id}
                type="button"
                className="adm-single__card"
                onClick={() => scrollToAdminSection(section.id)}
              >
                <span className="adm-single__card-icon"><Icon size={16} /></span>
                <span className="adm-single__card-copy">
                  <b>{section.label}</b>
                  <i>{section.hint}</i>
                </span>
                <ChevronRight size={14} className="adm-single__card-go" />
              </button>
            );
          })}
        </div>
      </header>

      {ADMIN_SECTIONS.map((section) => {
        const View = VIEWS[section.id];
        return (
          <motion.section
            key={section.id}
            id={`admin-${section.id}`}
            className="adm-single__section"
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.04 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="adm-single__section-head">
              <span className="adm-single__section-num">{ADMIN_SECTIONS.findIndex((s) => s.id === section.id) + 1}</span>
              <div>
                <h2>{section.label}</h2>
                <p>{section.hint}</p>
              </div>
            </div>
            <View />
          </motion.section>
        );
      })}

      {showTop && (
        <button
          type="button"
          className="adm-single__top"
          onClick={() => {
            const scroller = document.getElementById('admin-scroll');
            if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          aria-label="Back to the top"
        >
          <ArrowUp size={16} />
        </button>
      )}
    </div>
  );
}
