import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ADMIN_SECTIONS, scrollToAdminSection } from '../utils/adminSections';

export default function AdminDockControls() {
  const [active, setActive] = useState('overview');
  const index = Math.max(0, ADMIN_SECTIONS.findIndex((section) => section.id === active));

  useEffect(() => {
    const onSection = (event) => setActive(event.detail);
    window.addEventListener('admin:active-section', onSection);
    return () => window.removeEventListener('admin:active-section', onSection);
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'ArrowRight' && index < ADMIN_SECTIONS.length - 1) {
        scrollToAdminSection(ADMIN_SECTIONS[index + 1].id);
      } else if (event.key === 'ArrowLeft' && index > 0) {
        scrollToAdminSection(ADMIN_SECTIONS[index - 1].id);
      } else if (['1', '2', '3', '4'].includes(event.key)) {
        const target = ADMIN_SECTIONS[Number(event.key) - 1];
        if (target) scrollToAdminSection(target.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [index]);

  return (
    <footer className="lx-bottom-dock" aria-label="Admin section controls">
      <div className="lx-dock-inner" style={{ maxWidth: 1180 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="lx-dock-arrow-btn"
            onClick={() => index > 0 && scrollToAdminSection(ADMIN_SECTIONS[index - 1].id)}
            disabled={index === 0}
            aria-label="Previous section"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="lx-dock-arrow-btn"
            onClick={() => index < ADMIN_SECTIONS.length - 1 && scrollToAdminSection(ADMIN_SECTIONS[index + 1].id)}
            disabled={index === ADMIN_SECTIONS.length - 1}
            aria-label="Next section"
          >
            <ChevronRight size={18} />
          </button>
          <span style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 650 }}>
            <kbd style={{ padding: '2px 5px', borderRadius: 4, background: '#fffbeb', border: '1px solid rgba(217, 119, 6, 0.3)', color: '#92400e', fontSize: 10 }}>←</kbd>{' '}
            <kbd style={{ padding: '2px 5px', borderRadius: 4, background: '#fffbeb', border: '1px solid rgba(217, 119, 6, 0.3)', color: '#92400e', fontSize: 10 }}>→</kbd>
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          {ADMIN_SECTIONS.map((section) => {
            const isActive = section.id === active;
            const Icon = section.icon;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => scrollToAdminSection(section.id)}
                aria-current={isActive ? 'true' : undefined}
                style={{
                  padding: '5px 11px',
                  borderRadius: 999,
                  border: isActive ? '1.5px solid rgba(217, 119, 6, 0.55)' : '1px solid rgba(217, 119, 6, 0.2)',
                  background: isActive ? 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)' : 'rgba(255, 255, 255, 0.85)',
                  color: isActive ? '#92400e' : '#64748b',
                  fontSize: 11,
                  fontWeight: isActive ? 850 : 650,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  boxShadow: isActive ? '0 2px 10px rgba(217, 119, 6, 0.18)' : 'none',
                  transition: 'all 0.16s ease'
                }}
              >
                <Icon size={12} color={isActive ? '#d97706' : '#94a3b8'} />
                <span>{section.label}</span>
              </button>
            );
          })}
        </div>

        <span
          style={{
            fontSize: 10.5,
            fontWeight: 800,
            letterSpacing: '0.06em',
            color: '#92400e',
            background: '#fffbeb',
            border: '1px solid rgba(217, 119, 6, 0.35)',
            padding: '4px 10px',
            borderRadius: 999,
            whiteSpace: 'nowrap'
          }}
        >
          SOVEREIGN ADMIN
        </span>
      </div>
    </footer>
  );
}
