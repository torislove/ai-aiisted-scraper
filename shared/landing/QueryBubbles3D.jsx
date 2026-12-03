import React, { useEffect, useRef } from 'react';
import { ArrowUpRight, Shuffle } from 'lucide-react';
import { FlagSphere } from '../ui/FlagChip';

/**
 * QueryBubbles3D
 * Floating 3D suggestion bubbles that teach the ideal query shape for each of the
 * five sovereign markets. Every bubble is a real, clickable example: picking one
 * fills the search pod so a first-time user never has to guess how to type.
 */

const MASTER_SUGGESTIONS = [
  { code: 'IN', text: 'Paint dealers in Guntur District', query: 'Paint Dealers', city: 'Guntur District, Andhra Pradesh', primary: true },
  { code: 'IN', text: 'Hospitals in Telangana', query: 'Hospitals', city: 'Telangana' },
  { code: 'US', text: 'Dental clinics in Travis County', query: 'Dental Clinics', city: 'Travis County, Texas', primary: true },
  { code: 'US', text: 'Roofing contractors in Harris County', query: 'Roofing Contractors', city: 'Harris County, Texas' },
  { code: 'GB', text: 'Private hospitals in Greater London', query: 'Private Hospitals', city: 'Greater London, England', primary: true },
  { code: 'GB', text: 'Gas Safe engineers in Greater Manchester', query: 'Gas Safe Engineers', city: 'Greater Manchester, England' },
  { code: 'AU', text: 'Physiotherapy in Greater Sydney', query: 'Physiotherapy Clinics', city: 'Greater Sydney, New South Wales', primary: true },
  { code: 'AU', text: 'Solar installers in Victoria', query: 'Solar Installers', city: 'Victoria' },
  { code: 'AE', text: 'Dental clinics in Dubai Emirate', query: 'Dental Clinics', city: 'Dubai Emirate, Dubai', primary: true },
  { code: 'AE', text: 'Logistics in Abu Dhabi Region', query: 'Logistics Companies', city: 'Abu Dhabi Region, Abu Dhabi' }
];

const SUGGESTIONS = [
  { code: 'IN', text: 'Multi-speciality hospitals in Hyderabad', query: 'Hospitals', city: 'Hyderabad', primary: true },
  { code: 'IN', text: 'Dental clinics in Bengaluru', query: 'Dental Clinics', city: 'Bengaluru' },
  { code: 'US', text: 'Dental clinics in Austin', query: 'Dental Clinics', city: 'Austin', primary: true },
  { code: 'US', text: 'Personal injury attorneys in Chicago', query: 'Personal Injury Attorneys', city: 'Chicago' },
  { code: 'GB', text: 'Private hospitals in London', query: 'Private Hospitals', city: 'London', primary: true },
  { code: 'GB', text: 'Gas Safe engineers in Manchester', query: 'Gas Safe Engineers', city: 'Manchester' },
  { code: 'AU', text: 'Physiotherapy clinics in Sydney', query: 'Physiotherapy Clinics', city: 'Sydney', primary: true },
  { code: 'AU', text: 'Solar installers in Melbourne', query: 'Solar Installers', city: 'Melbourne' },
  { code: 'AE', text: 'Dental clinics in Dubai', query: 'Dental Clinics', city: 'Dubai', primary: true },
  { code: 'AE', text: 'Business setup consultants in Abu Dhabi', query: 'Business Setup Consultants', city: 'Abu Dhabi' },
];

// Two depth-staged columns hug the hero edges so the headline, pod and proof stay clear.
const STAGE = [
  { x: '11%', y: '13%', z: 70, s: 0.94, d: '-1.4s', t: '14s' },
  { x: '11%', y: '30%', z: 120, s: 1.0, d: '-5.2s', t: '16s' },
  { x: '11%', y: '47%', z: 40, s: 0.9, d: '-8.1s', t: '15s' },
  { x: '11%', y: '64%', z: 100, s: 0.96, d: '-2.6s', t: '17s' },
  { x: '11%', y: '81%', z: 55, s: 0.92, d: '-6.7s', t: '15s' },
  { x: '89%', y: '13%', z: 100, s: 0.96, d: '-3.9s', t: '16s' },
  { x: '89%', y: '30%', z: 45, s: 0.9, d: '-9.3s', t: '14s' },
  { x: '89%', y: '47%', z: 125, s: 1.01, d: '-4.4s', t: '18s' },
  { x: '89%', y: '64%', z: 65, s: 0.94, d: '-7.5s', t: '13s' },
  { x: '89%', y: '81%', z: 85, s: 0.92, d: '-2.1s', t: '17s' },
];


// Stable-but-random drift per bubble: each one gets its own path, depth and
// timing, so the field never moves as one synchronised block.
function noise(seed) {
  const value = Math.sin(seed * 9301 + 49297) * 233280;
  return value - Math.floor(value);
}

function motionFor(index) {
  const amp = 12 + noise(index + 1) * 17;
  const tx = (n) => `${((noise(index * 7 + n) - 0.5) * amp * 2).toFixed(1)}px`;
  const ty = (n) => `${((noise(index * 11 + n) - 0.5) * amp * 1.6).toFixed(1)}px`;
  const tz = (n) => `${Math.round((noise(index * 13 + n) - 0.3) * 54)}px`;
  const rot = (n) => `${((noise(index * 17 + n) - 0.5) * 16).toFixed(1)}deg`;
  return {
    '--dx1': tx(1), '--dy1': ty(1), '--dz1': tz(1), '--rx1': rot(1), '--ry1': rot(2),
    '--dx2': tx(2), '--dy2': ty(2), '--dz2': tz(2), '--rx2': rot(3), '--ry2': rot(4),
    '--dx3': tx(3), '--dy3': ty(3), '--dz3': tz(3), '--rx3': rot(5), '--ry3': rot(6),
    '--t': `${(13 + noise(index * 19) * 8).toFixed(1)}s`,
    '--d': `-${(noise(index * 23) * 14).toFixed(1)}s`
  };
}

export default function QueryBubbles3D({ variant = 'stage', onPick, activeCountry = 'IN', edition = 'client' }) {
  const isRail = variant === 'rail';
  const stageRef = useRef(null);
  const pool = edition === 'master' ? MASTER_SUGGESTIONS : SUGGESTIONS;
  const bubbles = isRail ? pool.filter((item) => item.primary) : pool;

  // The whole field leans with the pointer, so the depth reads as one 3D space
  // instead of ten independently floating chips.
  useEffect(() => {
    if (isRail) return undefined;
    const node = stageRef.current;
    if (!node || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let frame = 0;
    const onMove = (event) => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const tiltX = (0.5 - event.clientY / window.innerHeight) * 6;
        const tiltY = (event.clientX / window.innerWidth - 0.5) * 8;
        node.style.setProperty('--tilt-x', `${tiltX.toFixed(2)}deg`);
        node.style.setProperty('--tilt-y', `${tiltY.toFixed(2)}deg`);
      });
    };
    const reset = () => {
      node.style.setProperty('--tilt-x', '0deg');
      node.style.setProperty('--tilt-y', '0deg');
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('blur', reset);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('blur', reset);
    };
  }, [isRail]);

  const surprise = () => {
    const pick = pool[Math.floor(Math.random() * pool.length)];
    onPick?.(pick);
  };

  return (
    <div
      ref={stageRef}
      className={`qb3d qb3d--${variant}`}
      aria-label={edition === 'master' ? 'Example district and state sweeps across five markets' : 'Example searches across five markets'}
    >
      {!isRail && (
        <button type="button" className="qb3d__hint" onClick={surprise}>
          <Shuffle size={11} /> Surprise me
        </button>
      )}
      {bubbles.map((item) => {
        const pos = STAGE[pool.indexOf(item)] || STAGE[0];
        const isActive = item.code === activeCountry;
        return (
          <button
            key={`${item.code}-${item.city}-${item.query}`}
            type="button"
            className={`qb3d__slot qb3d__slot--${item.code.toLowerCase()}${isActive ? ' is-active' : ''}`}
            style={{
              '--x': pos.x,
              '--y': pos.y,
              '--z': `${pos.z}px`,
              '--s': pos.s,
              ...motionFor(pool.indexOf(item))
            }}
            onClick={() => onPick?.(item)}
            aria-label={`Try this search: ${item.text}`}
            title={`Try: ${item.text}`}
          >
            <span className="qb3d__bubble">
              <span className="qb3d__flag"><FlagSphere code={item.code} size={16} /></span>
              <span className="qb3d__text">{item.text}</span>
              <span className="qb3d__code">{item.code}</span>
              <ArrowUpRight size={12} className="qb3d__go" aria-hidden="true" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
