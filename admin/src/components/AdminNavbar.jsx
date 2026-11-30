import React, { useState, useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ExternalLink, Laptop, Server, LogOut, Menu, X } from 'lucide-react';
import BrandLogo from './BrandLogo';
import { adminFetch, MASTER_URL, CLIENT_URL } from '../apiConfig';
import useIsMobileViewport from '../hooks/useIsMobileViewport';
import { ADMIN_SECTIONS, scrollToAdminSection } from '../utils/adminSections';

export default function AdminNavbar({ onLogout }) {
  const [engineAlive, setEngineAlive] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [section, setSection] = useState('overview');
  const isMobile = useIsMobileViewport(980);

  const masterUrl = `${MASTER_URL}/command`;
  const clientUrl = `${CLIENT_URL}/command`;

  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const res = await adminFetch('/api/admin/overview');
        if (alive) setEngineAlive(res.ok);
      } catch (_) {
        if (alive) setEngineAlive(false);
      }
    };
    check();
    const interval = setInterval(check, 10000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const onSection = (event) => setSection(event.detail);
    window.addEventListener('admin:active-section', onSection);
    return () => window.removeEventListener('admin:active-section', onSection);
  }, []);

  const jump = (id) => {
    setMobileOpen(false);
    scrollToAdminSection(id);
  };

  return (
    <header className="lx-single-nav" style={{ zIndex: 40 }}>
      <div className="lx-single-nav-inner" style={{ maxWidth: 1380, padding: '0 20px' }}>
        {/* Zone 1 (Left): Golden Brand */}
        <NavLink to="/" style={{ textDecoration: 'none', flexShrink: 0 }}>
          <BrandLogo size={32} />
        </NavLink>

        {/* Zone 2 (Center): Liquid 3D Gold Navigation Capsule (Desktop) */}
        {!isMobile && (
          <nav
            aria-label="Admin Navigation"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              padding: '4px',
              borderRadius: 999,
              background: 'rgba(255, 251, 235, 0.72)',
              border: '1px solid rgba(217, 119, 6, 0.25)',
              boxShadow: 'inset 0 1px 1px rgba(255, 255, 255, 0.95)'
            }}
          >
            {ADMIN_SECTIONS.map((item) => {
              const isActive = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => jump(item.id)}
                  aria-current={isActive ? 'true' : undefined}
                  style={{
                    position: 'relative',
                    border: 0,
                    background: 'transparent',
                    cursor: 'pointer',
                    fontSize: 11.5,
                    fontWeight: isActive ? 850 : 650,
                    color: isActive ? '#92400e' : '#475569',
                    padding: '5px 12px',
                    borderRadius: 999,
                    whiteSpace: 'nowrap',
                    transition: 'color 0.16s ease'
                  }}
                >
                  {isActive && (
                    <motion.span
                      layoutId="adminGoldNavPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        borderRadius: 999,
                        background: 'linear-gradient(135deg, #ffffff 0%, #fffbeb 100%)',
                        border: '1.5px solid rgba(217, 119, 6, 0.45)',
                        boxShadow: '0 2px 10px rgba(217, 119, 6, 0.18)',
                        zIndex: 0
                      }}
                    />
                  )}
                  <span style={{ position: 'relative', zIndex: 1 }}>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Zone 3 (Right): Live Telemetry + Master & Client Launchers */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 10px',
              borderRadius: 999,
              background: engineAlive ? '#ecfdf5' : '#fef2f2',
              border: engineAlive ? '1px solid #a7f3d0' : '1px solid #fecaca',
              fontSize: 10.5,
              fontWeight: 800,
              color: engineAlive ? '#047857' : '#b91c1c'
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                backgroundColor: engineAlive ? '#10b981' : '#ef4444',
                boxShadow: engineAlive ? '0 0 8px #10b981' : 'none'
              }}
            />
            <span>{engineAlive ? 'LIVE' : 'OFFLINE'}</span>
          </div>

          {!isMobile ? (
            <>
              <a
                href={masterUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  textDecoration: 'none',
                  padding: '5px 10px',
                  borderRadius: 9,
                  background: '#0b1120',
                  border: '1px solid rgba(251, 191, 36, 0.5)',
                  color: '#fde68a',
                  fontSize: 11,
                  fontWeight: 750,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5
                }}
                title={`Open Territory Fleet Command (${masterUrl})`}
              >
                <Server size={11} color="#fbbf24" />
                <span>Territory Fleet</span>
                <ExternalLink size={10} />
              </a>

              <a
                href={clientUrl}
                target="_blank"
                rel="noreferrer"
                className="admin-btn-gold"
                style={{
                  textDecoration: 'none',
                  padding: '5px 10px',
                  borderRadius: 9,
                  fontSize: 11,
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5
                }}
                title={`Open City Cockpit (${clientUrl})`}
              >
                <Laptop size={11} />
                <span>City Cockpit</span>
                <ExternalLink size={10} />
              </a>

              {onLogout && (
                <button
                  onClick={onLogout}
                  style={{
                    background: 'rgba(239, 68, 68, 0.08)',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    color: '#ef4444',
                    borderRadius: 9,
                    padding: '5px 10px',
                    fontSize: 11,
                    fontWeight: 750,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5
                  }}
                  title="Sign Out of Admin Console"
                >
                  <LogOut size={11} />
                  <span>Sign Out</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle Admin Menu"
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                border: '1px solid rgba(217, 119, 6, 0.32)',
                background: '#fffbeb',
                color: '#92400e',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          )}
        </div>
      </div>

      {isMobile && mobileOpen && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: '12px 16px 14px',
            borderTop: '1px solid rgba(217, 119, 6, 0.22)',
            background: 'rgba(255, 255, 255, 0.98)'
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
            {ADMIN_SECTIONS.map((item) => {
              const isActive = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => jump(item.id)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 10,
                    fontSize: 12,
                    fontWeight: 750,
                    background: isActive ? '#fffbeb' : '#f8fafc',
                    border: `1px solid ${isActive ? '#d97706' : '#e2e8f0'}`,
                    color: isActive ? '#92400e' : '#334155',
                    cursor: 'pointer'
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
            <a href={masterUrl} target="_blank" rel="noreferrer" style={{ flex: 1, textAlign: 'center', textDecoration: 'none', padding: '9px 10px', borderRadius: 10, background: '#0b1120', color: '#fde68a', fontSize: 11.5, fontWeight: 750 }}>
              Territory Fleet
            </a>
            <a href={clientUrl} target="_blank" rel="noreferrer" className="admin-btn-gold" style={{ flex: 1, textAlign: 'center', textDecoration: 'none', padding: '9px 10px', borderRadius: 10, fontSize: 11.5, fontWeight: 800 }}>
              City Cockpit
            </a>
            {onLogout && (
              <button onClick={() => { setMobileOpen(false); onLogout(); }} style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid rgba(239,68,68,0.3)', background: '#fef2f2', color: '#dc2626', fontSize: 11.5, fontWeight: 800, cursor: 'pointer' }}>
                Sign Out
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
