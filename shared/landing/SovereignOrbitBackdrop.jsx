import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { FlagSphere } from '../ui/FlagChip';
import useIsMobileViewport from '../hooks/useIsMobileViewport';

const ORBIT_PINS = [
  { cc: 'IN', text: 'Photographers in Hyderabad', accent: '#d97706', top: '10%', left: '2.5%', dx: 12, dy: -10, dur: 8.5 },
  { cc: 'US', text: 'Photographers in Dallas', accent: '#0284c7', top: '12%', right: '2.5%', dx: -14, dy: 9, dur: 9.5 },
  { cc: 'IN', text: 'Business Schools in Hyderabad', accent: '#10b981', top: '34%', left: '1.5%', dx: 10, dy: 12, dur: 10.5 },
  { cc: 'GB', text: 'Solicitors in London', accent: '#0284c7', top: '32%', right: '2%', dx: -12, dy: -11, dur: 9 },
  { cc: 'AU', text: 'Dental Implants in Sydney', accent: '#10b981', top: '58%', left: '2.5%', dx: 14, dy: -8, dur: 10 },
  { cc: 'AE', text: 'Real Estate in Dubai', accent: '#d97706', top: '56%', right: '2.5%', dx: -10, dy: 12, dur: 11 },
  { cc: 'US', text: 'HVAC Repair in Austin', accent: '#e11d48', top: '79%', left: '5%', dx: 9, dy: -10, dur: 11.5 },
  { cc: 'GB', text: 'Driving Schools in Manchester', accent: '#d97706', top: '79%', right: '5%', dx: -11, dy: -9, dur: 10.2 },
  { cc: 'AE', text: 'Cold Storage in Abu Dhabi', accent: '#0284c7', top: '21%', left: '10%', dx: 8, dy: 8, dur: 12 },
  { cc: 'AU', text: 'Smash Repairs in Melbourne', accent: '#e11d48', top: '44%', right: '10%', dx: -9, dy: 9, dur: 11.8 }
];

export default function SovereignOrbitBackdrop({ activeCountry = 'IN' }) {
  const reduceMotion = useReducedMotion();
  const isCompact = useIsMobileViewport(1120);

  if (isCompact) return null;

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: '50%',
        transform: 'translateX(-50%)',
        width: '100vw',
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 0
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(circle at 18% 24%, rgba(245, 158, 11, 0.11), transparent 38%), ' +
            'radial-gradient(circle at 84% 28%, rgba(2, 132, 199, 0.09), transparent 36%), ' +
            'radial-gradient(circle at 50% 78%, rgba(16, 185, 129, 0.08), transparent 42%)'
        }}
      />

      {ORBIT_PINS.map((pin, idx) => {
        const isCurrent = pin.cc === activeCountry;
        return (
          <motion.div
            key={`${pin.cc}-${pin.text}`}
            initial={false}
            animate={reduceMotion ? undefined : {
              x: [0, pin.dx, 0],
              y: [0, pin.dy, 0],
              opacity: isCurrent ? [0.85, 1, 0.85] : [0.58, 0.78, 0.58]
            }}
            transition={reduceMotion ? undefined : {
              duration: pin.dur,
              repeat: Infinity,
              ease: 'easeInOut',
              delay: idx * 0.3
            }}
            className="lp-glass-pill-3d"
            style={{
              position: 'absolute',
              top: pin.top,
              left: pin.left,
              right: pin.right,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '7px 12px',
              borderRadius: 999,
              border: `1px solid ${isCurrent ? pin.accent : 'rgba(217, 119, 6, 0.28)'}`,
              fontSize: 11.5,
              fontWeight: isCurrent ? 800 : 700,
              color: '#1e293b',
              whiteSpace: 'nowrap'
            }}
          >
            <FlagSphere code={pin.cc} size={13} />
            <span>{pin.text}</span>
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: 999,
                background: pin.accent,
                opacity: isCurrent ? 1 : 0.65
              }}
            />
          </motion.div>
        );
      })}
    </div>
  );
}
