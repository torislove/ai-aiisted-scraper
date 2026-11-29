import React, { useEffect, useRef } from 'react';
import useIsMobileViewport from '../hooks/useIsMobileViewport';

export default function GoldenParticleCanvas({ tone = 'light', intensity = 1 }) {
  const canvasRef = useRef(null);
  const isMobile = useIsMobileViewport(767);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return undefined;

    const reduceMotion = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const baseCount = isMobile ? 16 : 36;
    const count = Math.max(10, Math.round(baseCount * intensity));
    const palette = tone === 'dark'
      ? ['rgba(251, 191, 36, 0.42)', 'rgba(245, 158, 11, 0.34)', 'rgba(254, 243, 199, 0.28)']
      : ['rgba(217, 119, 6, 0.24)', 'rgba(245, 158, 11, 0.22)', 'rgba(180, 83, 9, 0.16)', 'rgba(2, 132, 199, 0.12)'];

    const particles = Array.from({ length: count }, (_, idx) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.34,
      vy: (Math.random() - 0.5) * 0.34 - 0.08,
      r: 1.5 + Math.random() * (isMobile ? 2.1 : 2.6),
      color: palette[idx % palette.length],
      phase: Math.random() * Math.PI * 2
    }));

    const pointer = { x: -9999, y: -9999, active: false };
    const ripples = [];

    const onPointerMove = (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };
    const onPointerLeave = () => {
      pointer.active = false;
    };
    const onTouchStart = (e) => {
      const t = e.touches?.[0];
      if (!t) return;
      pointer.x = t.clientX;
      pointer.y = t.clientY;
      pointer.active = true;
      ripples.push({ x: t.clientX, y: t.clientY, r: 8, alpha: 0.42 });
      if (ripples.length > 5) ripples.shift();
    };
    const onTouchMove = (e) => {
      const t = e.touches?.[0];
      if (!t) return;
      pointer.x = t.clientX;
      pointer.y = t.clientY;
      pointer.active = true;
    };
    const onTouchEnd = () => {
      pointer.active = false;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });

    let frame = 0;
    const render = () => {
      rafId = window.requestAnimationFrame(render);
      if (document.hidden) return;
      frame += 1;

      ctx.clearRect(0, 0, width, height);

      // Cursor / touch soft golden aura
      if (pointer.active) {
        const grad = ctx.createRadialGradient(pointer.x, pointer.y, 4, pointer.x, pointer.y, isMobile ? 110 : 150);
        grad.addColorStop(0, tone === 'dark' ? 'rgba(251, 191, 36, 0.14)' : 'rgba(245, 158, 11, 0.10)');
        grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, isMobile ? 110 : 150, 0, Math.PI * 2);
        ctx.fill();
      }

      // Touch golden wave ripples
      for (let i = ripples.length - 1; i >= 0; i -= 1) {
        const rp = ripples[i];
        rp.r += 3.2;
        rp.alpha *= 0.94;
        if (rp.alpha < 0.02) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `rgba(217, 119, 6, ${rp.alpha.toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        if (pointer.active) {
          const dx = pointer.x - p.x;
          const dy = pointer.y - p.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > 25 && distSq < 22000) {
            const force = isMobile ? -0.018 : 0.014;
            p.vx += (dx / Math.sqrt(distSq)) * force;
            p.vy += (dy / Math.sqrt(distSq)) * force;
          }
        }

        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx + Math.sin(frame * 0.012 + p.phase) * 0.14;
        p.y += p.vy - 0.04;

        if (p.x < -12) p.x = width + 12;
        else if (p.x > width + 12) p.x = -12;
        if (p.y < -12) p.y = height + 12;
        else if (p.y > height + 12) p.y = -12;

        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();

        if (!isMobile && i + 1 < particles.length) {
          for (let j = i + 1; j < particles.length; j += 1) {
            const q = particles[j];
            const ddx = p.x - q.x;
            const ddy = p.y - q.y;
            const d2 = ddx * ddx + ddy * ddy;
            if (d2 < 11000) {
              ctx.strokeStyle = tone === 'dark' ? 'rgba(251, 191, 36, 0.06)' : 'rgba(217, 119, 6, 0.055)';
              ctx.lineWidth = 0.8;
              ctx.beginPath();
              ctx.moveTo(p.x, p.y);
              ctx.lineTo(q.x, q.y);
              ctx.stroke();
            }
          }
        }
      }
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [isMobile, tone, intensity]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 0
      }}
    />
  );
}
