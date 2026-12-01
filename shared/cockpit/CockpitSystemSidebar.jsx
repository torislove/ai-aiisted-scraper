import React, { useState } from 'react';
import { PanelRightClose, PanelRightOpen, Monitor, Cpu, HardDrive, ExternalLink } from 'lucide-react';
import Browser3DEmblem from './Browser3DEmblem';
import CockpitTaskManager from './CockpitTaskManager';

export default function CockpitSystemSidebar({
  extension = {},
  scanning = false,
  isMaster = false
}) {
  const [collapsed, setCollapsed] = useState(false);

  const hardware = extension?.hardware || {};
  const userBrowser = extension?.userBrowser || {};
  const policy = extension?.policy || {};
  const metrics = extension?.metrics || {};
  const installed = Boolean(extension?.installed);
  const connected = Boolean(extension?.connected);

  const statusTone = policy?.enabled === false
    ? 'paused'
    : (installed || connected ? 'live' : 'standby');

  const browserSlug = userBrowser.slug || 'edge';
  const browserName = hardware.browserName || userBrowser.name || 'Microsoft Edge';
  const osLabel = hardware.osLabel || 'Desktop PC';
  const gpuLabel = hardware.gpuLabel || 'Hardware Graphics';
  const ramGb = Number(hardware.ramGb) || 8;
  const cpuCores = Number(hardware.cpuCores) || 8;
  const cpuModel = hardware.cpuModel ? hardware.cpuModel.replace(/\(R\)|\(TM\)|CPU/gi, '').trim().slice(0, 26) : `${cpuCores}-Core Processor`;

  if (collapsed) {
    return (
      <aside className="lp-cockpit-right lp-cockpit-right--collapsed">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Expand PC Hardware & Live Task Manager"
          style={{
            width: '100%',
            padding: 10,
            borderRadius: 14,
            border: '1px solid rgba(255,255,255,0.14)',
            background: 'linear-gradient(160deg, rgba(15, 23, 42, 0.94), rgba(15, 23, 42, 0.86))',
            color: '#f8fafc',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
            cursor: 'pointer'
          }}
        >
          <PanelRightOpen size={15} color="#34d399" />
          <Browser3DEmblem browserSlug={browserSlug} browserName={browserName} statusTone={statusTone} size={34} />
          <span className="lp-tabular" style={{ fontSize: 10, fontWeight: 800, color: '#6ee7b7' }}>{ramGb}G</span>
        </button>
      </aside>
    );
  }

  return (
    <aside className="lp-cockpit-right lp-hud-aurora" aria-label="PC Hardware and Live Task Manager">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingBottom: 10, borderBottom: '1px solid rgba(255,255,255,0.09)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
          <Browser3DEmblem browserSlug={browserSlug} browserName={browserName} statusTone={statusTone} size={52} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 10, fontWeight: 850, letterSpacing: '0.07em', textTransform: 'uppercase', color: isMaster ? '#fbbf24' : '#34d399' }}>
              {isMaster ? 'Master Cockpit Node' : 'Client Cockpit Node'}
            </div>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: '#f8fafc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {browserName}
            </div>
            <div style={{ fontSize: 10.5, fontWeight: 650, color: installed && connected ? '#6ee7b7' : '#cbd5e1' }}>
              {installed && connected
                ? `Extension v${extension.version || '2.1.0'} · Paired`
                : installed
                  ? `Extension v${extension.version || '2.1.0'} · Ready`
                  : 'Browser Direct Engine'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed(true)}
          title="Collapse sidebar"
          aria-label="Collapse Live Task Manager sidebar"
          style={{
            width: 28,
            height: 28,
            borderRadius: 8,
            border: '1px solid rgba(255,255,255,0.12)',
            background: 'rgba(255,255,255,0.06)',
            color: '#94a3b8',
            display: 'grid',
            placeItems: 'center',
            cursor: 'pointer',
            flexShrink: 0
          }}
        >
          <PanelRightClose size={14} />
        </button>
      </div>

      {/* Detected PC Configuration */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
        <div style={{ padding: '7px 9px', borderRadius: 10, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ fontSize: 9.5, fontWeight: 800, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 4 }}>
            <HardDrive size={10} color="#38bdf8" /> MEMORY
          </div>
          <div className="lp-tabular" style={{ fontSize: 12.5, fontWeight: 800, color: '#f8fafc', marginTop: 2 }}>
            {ramGb} GB RAM
          </div>
        </div>

        <div style={{ padding: '7px 9px', borderRadius: 10, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ fontSize: 9.5, fontWeight: 800, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Monitor size={10} color="#fbbf24" /> SYSTEM
          </div>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: '#f8fafc', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {osLabel}
          </div>
        </div>

        <div style={{ gridColumn: '1 / -1', padding: '7px 9px', borderRadius: 10, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 9.5, fontWeight: 800, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 4 }}>
              <Cpu size={10} color="#34d399" /> PC CONFIGURATION
            </div>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#e2e8f0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
              {cpuModel} · {gpuLabel}
            </div>
          </div>
        </div>
      </div>

      {/* Live Task Manager */}
      <CockpitTaskManager
        hardware={hardware}
        metrics={metrics}
        policy={policy}
        scanning={scanning}
        connected={connected}
        installed={installed}
      />

      {!installed && userBrowser.storeUrl && (
        <a
          href={userBrowser.storeUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            padding: '8px 10px',
            borderRadius: 10,
            background: 'linear-gradient(135deg, #059669, #10b981)',
            color: '#ffffff',
            fontSize: 11.5,
            fontWeight: 800,
            textDecoration: 'none',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.35)'
          }}
        >
          <ExternalLink size={13} />
          <span>Add {userBrowser.badge || 'Browser'} Accelerator</span>
        </a>
      )}
    </aside>
  );
}
