import React from 'react';
import { Laptop, Server } from 'lucide-react';

/**
 * EditionSwitchPill
 * One control to move between the City Cockpit (Client) and the Territory Fleet
 * (Master). Both editions share a single account and session.
 */
export default function EditionSwitchPill({ isMaster = false, onRequestSwitch, theme = 'light' }) {
  const dark = theme === 'dark';

  const base = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    padding: dark ? '5px 9px' : '4px 9px',
    borderRadius: 7,
    border: '1px solid transparent',
    background: 'transparent',
    cursor: 'pointer',
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.01em',
    transition: 'background 150ms ease, border-color 150ms ease, color 150ms ease, box-shadow 150ms ease'
  };

  const active = dark
    ? {
      background: 'linear-gradient(135deg, rgba(251, 191, 36, 0.24), rgba(217, 119, 6, 0.16))',
      borderColor: 'rgba(251, 191, 36, 0.55)',
      color: '#fef3c7',
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 0 18px -8px rgba(251,191,36,0.8)'
    }
    : {
      background: '#ffffff',
      borderColor: '#e6eaf0',
      color: '#0b1220',
      boxShadow: '0 1px 2px rgba(16, 24, 40, 0.06)'
    };

  const idle = {
    color: dark ? '#94a3b8' : '#64748b',
    boxShadow: 'none'
  };

  return (
    <div
      role="group"
      aria-label="Workspace edition"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: 3,
        borderRadius: 10,
        background: dark ? 'rgba(255,255,255,0.06)' : '#f7f9fc',
        border: dark ? '1px solid rgba(255,255,255,0.12)' : '1px solid #e6eaf0',
        backdropFilter: dark ? 'blur(12px)' : 'none',
        gap: 2,
        flexShrink: 0
      }}
    >
      <button
        type="button"
        onClick={() => onRequestSwitch?.('client')}
        title="Client — one city, locality-level cockpit for sales teams"
        aria-pressed={!isMaster}
        style={{ ...base, ...(!isMaster ? active : idle) }}
      >
        <Laptop size={12} />
        <span>Client</span>
      </button>
      <button
        type="button"
        onClick={() => onRequestSwitch?.('master')}
        title="Master — district and state fleet for territory operators"
        aria-pressed={isMaster}
        style={{ ...base, ...(isMaster ? active : idle) }}
      >
        <Server size={12} />
        <span>Master</span>
      </button>
    </div>
  );
}
