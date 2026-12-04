import React from 'react';
import { motion } from 'framer-motion';
import { Cpu, ShieldCheck, ArrowRight, CheckCircle2, RotateCcw, Sparkles } from 'lucide-react';
import { readBrowserMemoryTelemetry } from '@shared/utils/browserRamWorker';
import { getMobileRamProfile } from '@shared/utils/deviceDetect';

/**
 * RamGuidanceStrip.jsx
 * Inline, popup-free animated strip reporting how much of the user's device RAM
 * & Web Workers are safely harnessed (without crashing Chrome/Mobile) and what to do next.
 */
export default function RamGuidanceStrip({
  scanning = false,
  isComplete = false,
  stopped = false,
  totalLeads = 0,
  doneUnits = 0,
  totalUnits = 1
}) {
  const ramStats = readBrowserMemoryTelemetry();
  const profile = getMobileRamProfile({ ramGb: ramStats.ramGb, cpuCores: ramStats.cores });
  const deviceGb = Number(ramStats.ramGb || 8);
  const workerCount = Number(ramStats.workerThreads || 2);
  const heapSafe = !ramStats.crashGuardActive;

  let activeStep = 0;
  let headline = 'Ready to harness your device RAM safely';
  let nextAction = 'Enter a category & city or state to dispatch parallel workers directly in your RAM.';
  let tone = { bg: '#f8fafc', border: '#e2e8f0', badge: '#0f766e', badgeBg: '#f0fdfa', dot: '#10b981' };

  if (scanning) {
    activeStep = 1;
    headline = `Using your device RAM (~${deviceGb} GB · ${workerCount} Web Workers) safely`;
    nextAction = 'Keep this tab open — zones process in your device RAM with crash-guard so our 512 MB cloud stays light.';
    tone = { bg: '#fffbeb', border: '#fde68a', badge: '#b45309', badgeBg: '#fef3c7', dot: '#f59e0b' };
  } else if (stopped) {
    activeStep = 2;
    headline = `Paused safely at ${doneUnits}/${totalUnits} zones in your device RAM`;
    nextAction = 'Click Resume anytime — unscraped zones pick up automatically at 0 extra credit.';
    tone = { bg: '#fff1f2', border: '#fecdd3', badge: '#be123c', badgeBg: '#ffe4e6', dot: '#e11d48' };
  } else if (isComplete || totalLeads > 0) {
    activeStep = 3;
    headline = `${totalLeads.toLocaleString()} leads processed cleanly via ${workerCount} Web Workers`;
    nextAction = 'Click Download CSV or Folders for instant local spreadsheet export with zero popup delays.';
    tone = { bg: '#ecfdf5', border: '#a7f3d0', badge: '#047857', badgeBg: '#d1fae5', dot: '#059669' };
  }

  const steps = [
    { id: 1, label: '1. Keep tab open (Device RAM active)', icon: Cpu },
    { id: 2, label: '2. Workers crunch zones safely', icon: scanning ? Sparkles : RotateCcw },
    { id: 3, label: '3. Export CSV / Open Folder', icon: CheckCircle2 }
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      style={{
        padding: '8px 11px',
        borderRadius: 11,
        background: tone.bg,
        border: `1px solid ${tone.border}`,
        display: 'flex',
        flexDirection: 'column',
        gap: 6
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <motion.span
            animate={{ scale: scanning ? [1, 1.25, 1] : 1, opacity: scanning ? [1, 0.55, 1] : 1 }}
            transition={{ repeat: scanning ? Infinity : 0, duration: 1.4 }}
            style={{ width: 7, height: 7, borderRadius: '50%', background: tone.dot, flexShrink: 0 }}
          />
          <span style={{ fontSize: 11.5, fontWeight: 750, color: '#0f172a' }}>{headline}</span>
          <span
            className="lp-tabular"
            style={{
              fontSize: 10, fontWeight: 750, color: tone.badge, background: tone.badgeBg,
              padding: '1px 7px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: 4
            }}
          >
            <ShieldCheck size={10} />
            {profile.isMobile ? 'Mobile Safe RAM' : 'Desktop Turbo RAM'} · {heapSafe ? 'Crash-Guard OK' : 'Auto-Spill Active'}
          </span>
        </div>

        <span style={{ fontSize: 11, fontWeight: 600, color: '#334155', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <ArrowRight size={11} style={{ color: tone.badge, flexShrink: 0 }} />
          {nextAction}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {steps.map((st) => {
          const Icon = st.icon;
          const isActive = activeStep === st.id || (isComplete && st.id === 3);
          return (
            <motion.span
              key={st.id}
              animate={{ scale: isActive ? 1.02 : 1 }}
              transition={{ duration: 0.25 }}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                fontSize: 10.5, fontWeight: isActive ? 750 : 600,
                padding: '2px 8px', borderRadius: 7,
                background: isActive ? '#ffffff' : 'rgba(255,255,255,0.55)',
                color: isActive ? '#0f172a' : '#64748b',
                border: isActive ? `1px solid ${tone.border}` : '1px solid transparent'
              }}
            >
              <Icon size={10} style={{ color: isActive ? tone.badge : '#64748b' }} />
              {st.label}
            </motion.span>
          );
        })}
      </div>
    </motion.div>
  );
}
