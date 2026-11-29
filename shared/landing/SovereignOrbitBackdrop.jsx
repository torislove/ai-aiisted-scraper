import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { FlagSphere } from '../ui/FlagChip';

const ORBIT_PINS = [
  { cc: 'IN', text: 'Photographers in Hyderabad', accent: '#d97706', top: '12%', left: '3%', dx: 12, dy: -10, dur: 9 },
  { cc: 'US', text: 'Photographers in Dallas', accent: '#0284c7', top: '16%', right: '3%', dx: -14, dy: 9, dur: 10 },
  { cc: 'IN', text: 'Business Schools in Hyderabad', accent: '#10b981', top: '36%', left: '1.5%', dx: 10, dy: 12, dur: 11 },
  { cc: 'GB', text: 'Solicitors in London', accent: '#0284c7', top: '34%', right: '2%', dx: -12, dy: -11, dur: 9.5 },
  { cc: 'AU', text: 'Dental Implants in Sydney', accent: '#10b981', top: '60%', left: '3%', dx: 14, dy: -8, dur: 10.5 },
  { cc: 'AE', text: 'Real Estate in Dubai', accent: '#d97706', top: '58%', right: '2.5%', dx: -10, dy: 12, dur: 11.5 },
  { cc: 'US', text: 'HVAC Repair in Austin', accent: '#e11d48', top: '80%', left: '6%', dx: 9, dy: -10, dur: 12 },
  { cc: 'GB', text: 'Driving Schools in Manchester', accent: '#d97706', top: '80%', right: '5%', dx: -11, dy: -9, dur: 10.8 },
  { cc: 'AE', text: 'Cold Storage in Abu Dhabi', accent: '#0284c7', top: '24%', left: '12%', dx: 8, dy: 8, dur: 13 },
  { cc: 'AU', text: 'Smash Repairs in Melbourne', accent: '#e11d48', top: '48%', right: '11%', dx: -9, dy: 9, dur: 12.5 }
];

export default function SovereignOrbitBackdrop({ activeCountry = 'IN' }) {
  const reduceMotion = useReducedMotion();

  return (
    <div
      aria-hidden="true"
      className="hidden md:block"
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
            'radial-gradient(circle at 18% 24%, rgba(245, 158, 11, 0.08), transparent 36%), ' +
            'radial-gradient(circle at 84% 28%, rgba(2, 132, 199, 0.07), transparent 34%), ' +
            'radial-gradient(circle at 50% 78%, rgba(16, 185, 129, 0.06), transparent 40%)'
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
              opacity: isCurrent ? [0.72, 0.96, 0.72] : [0.36, 0.56, 0.36]
            }}
            transition={reduceMotion ? undefined : {
              duration: pin.dur,
              repeat: Infinity,
              ease: 'easeInOut',
              delay: idx * 0.35
            }}
            style={{
              position: 'absolute',
              top: pin.top,
              left: pin.left,
              right: pin.right,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '6px 11px',
              borderRadius: 999,
              background: isCurrent ? 'rgba(255, 255, 255, 0.94)' : 'rgba(255, 255, 255, 0.78)',
              border: `1px solid ${isCurrent ? pin.accent : 'rgba(148, 163, 184, 0.25)'}`,
              boxShadow: isCurrent
                ? '0 8px 22px -10px rgba(217, 119, 6, 0.32)'
                : '0 4px 12px -8px rgba(15, 23, 42, 0.12)',
              backdropFilter: 'blur(6px)',
              fontSize: 11.5,
              fontWeight: isCurrent ? 700 : 600,
              color: '#334155',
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
