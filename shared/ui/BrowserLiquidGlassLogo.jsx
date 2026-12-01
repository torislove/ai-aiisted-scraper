import React, { useEffect, useId, useRef } from 'react';
import { BROWSERS } from '../data/browsers';
import { BrowserMark } from './browserMarks';

/**
 * Liquid-glass browser mark: layered SVG inside a refractive glass bezel with
 * a specular sweep and a pointer-reactive tilt. Pointer tilt is skipped for
 * touch, reduced motion, and small sizes.
 */
export default function BrowserLiquidGlassLogo({
  browser = 'chrome',
  size = 72,
  tone = 'direct',
  tilt = true,
  className = '',
  label
}) {
  const rawId = useId();
  const uid = `bx${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const meta = BROWSERS[browser] || BROWSERS.chrome;
  const stageRef = useRef(null);
  const frameRef = useRef(0);
  const large = Number(size) >= 56;

  useEffect(() => {
    const node = stageRef.current;
    if (!node || !tilt || !large) return undefined;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    if (window.matchMedia('(pointer: coarse)').matches) return undefined;

    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;

    const render = () => {
      currentX += (targetX - currentX) * 0.14;
      currentY += (targetY - currentY) * 0.14;
      node.style.setProperty('--bx-ry', `${currentX.toFixed(2)}deg`);
      node.style.setProperty('--bx-rx', `${currentY.toFixed(2)}deg`);
      if (Math.abs(targetX - currentX) > 0.05 || Math.abs(targetY - currentY) > 0.05) {
        frameRef.current = requestAnimationFrame(render);
      } else {
        frameRef.current = 0;
      }
    };

    const start = () => {
      if (!frameRef.current) frameRef.current = requestAnimationFrame(render);
    };

    const onMove = (event) => {
      const rect = node.getBoundingClientRect();
      const px = (event.clientX - rect.left) / Math.max(1, rect.width);
      const py = (event.clientY - rect.top) / Math.max(1, rect.height);
      targetX = (px - 0.5) * 16;
      targetY = (0.5 - py) * 14;
      start();
    };

    const onLeave = () => {
      targetX = 0;
      targetY = 0;
      start();
    };

    node.addEventListener('pointermove', onMove, { passive: true });
    node.addEventListener('pointerleave', onLeave, { passive: true });
    return () => {
      node.removeEventListener('pointermove', onMove);
      node.removeEventListener('pointerleave', onLeave);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    };
  }, [tilt, large]);

  return (
    <div
      ref={stageRef}
      className={`bx-glass bx-glass--${meta.id} bx-glass--tone-${tone} ${large ? 'bx-glass--lg' : 'bx-glass--sm'} ${className}`}
      style={{ width: size, height: size, '--bx-size': `${size}px` }}
      role="img"
      aria-label={label || meta.name}
    >
      <span className="bx-glass__glow" aria-hidden="true" />
      <span className="bx-glass__bezel" aria-hidden="true" />
      <span className="bx-glass__mark">
        <BrowserMark browser={meta.id} uid={uid} />
      </span>
      <span className="bx-glass__spec" aria-hidden="true" />
      <span className="bx-glass__ring" aria-hidden="true" />
    </div>
  );
}
