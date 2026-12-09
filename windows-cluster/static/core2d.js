/**
 * static/core.js
 * Iron Man / Van de Graaff style J.A.R.V.I.S. plasma core (60fps canvas).
 * Energy rises while J.A.R.V.I.S. listens / thinks / speaks, GPU trains, or leads land.
 * Tesla arcs crackle from the central sphere toward the four orbital telemetry cards.
 */
(function () {
  class PlasmaCore {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.energy = 0.25;
      this.target = 0.25;
      this.mode = 'idle';
      this.boost = 0;
      this.t = 0;
      this.motes = Array.from({ length: 70 }, () => ({
        a: Math.random() * Math.PI * 2,
        r: 0.55 + Math.random() * 0.35,
        s: 0.1 + Math.random() * 0.4,
        z: Math.random(),
      }));
      this._resize();
      window.addEventListener('resize', () => this._resize());
      if (typeof ResizeObserver === 'function') new ResizeObserver(() => this._resize()).observe(canvas.parentElement);
      requestAnimationFrame((ts) => this._frame(ts));
    }

    _resize() {
      const p = this.canvas.parentElement.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.w = Math.max(240, p.width);
      this.h = Math.max(200, p.height);
      this.canvas.width = this.w * dpr;
      this.canvas.height = this.h * dpr;
      this.canvas.style.width = this.w + 'px';
      this.canvas.style.height = this.h + 'px';
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    setMode(mode) {
      this.mode = mode || 'idle';
      const map = { idle: 0.25, listening: 0.55, thinking: 0.8, speaking: 1.0 };
      this.target = map[this.mode] ?? 0.25;
    }

    pulse(amount = 0.6) {
      this.boost = Math.min(1.2, this.boost + amount);
    }

    _bolt(x1, y1, x2, y2, color, width, jag) {
      const ctx = this.ctx;
      const steps = 9;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      for (let i = 1; i < steps; i++) {
        const f = i / steps;
        const off = (Math.random() - 0.5) * jag * Math.sin(Math.PI * f);
        ctx.lineTo(x1 + dx * f + nx * off, y1 + dy * f + ny * off);
      }
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }

    _frame() {
      const ctx = this.ctx;
      this.t += 0.016;
      this.energy += (this.target - this.energy) * 0.06;
      this.boost *= 0.94;
      const e = Math.min(1.4, this.energy + this.boost);
      const w = this.w, h = this.h;
      const cx = w / 2, cy = h / 2;
      const R = Math.min(w, h) * 0.2;

      ctx.clearRect(0, 0, w, h);

      // outer glow
      const glow = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * (3.1 + e));
      glow.addColorStop(0, `rgba(34,211,238,${0.22 + e * 0.2})`);
      glow.addColorStop(0.5, 'rgba(16,185,129,0.06)');
      glow.addColorStop(1, 'rgba(3,7,18,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // orbit rings
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = `rgba(34,211,238,${0.12 + i * 0.05})`;
        ctx.beginPath();
        ctx.ellipse(cx, cy, R * (1.7 + i * 0.55), R * (0.55 + i * 0.22), this.t * (0.2 + i * 0.1) * (i % 2 ? -1 : 1), 0, Math.PI * 2);
        ctx.stroke();
      }

      // orbiting motes
      for (const m of this.motes) {
        m.a += m.s * 0.01 * (0.6 + e);
        const rr = R * (1.2 + m.r * 2.2);
        const x = cx + Math.cos(m.a) * rr;
        const y = cy + Math.sin(m.a) * rr * 0.55;
        ctx.fillStyle = `rgba(103,232,249,${0.25 + m.z * 0.5})`;
        ctx.beginPath();
        ctx.arc(x, y, 0.8 + m.z * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // tesla arcs toward the 4 orbital cards (corners) + random crackle
      const corners = [
        [w * 0.18, h * 0.04], [w * 0.82, h * 0.04],
        [w * 0.18, h * 0.96], [w * 0.82, h * 0.96],
      ];
      ctx.save();
      ctx.shadowBlur = 14;
      ctx.shadowColor = '#22d3ee';
      const arcCount = 3 + Math.floor(e * 8);
      for (let i = 0; i < arcCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const reach = R * (1.6 + Math.random() * (1.4 + e * 1.4));
        const tx = cx + Math.cos(a) * reach;
        const ty = cy + Math.sin(a) * reach * 0.8;
        this._bolt(cx + Math.cos(a) * R * 0.9, cy + Math.sin(a) * R * 0.9, tx, ty,
          Math.random() > 0.8 ? 'rgba(245,200,66,0.9)' : 'rgba(165,243,252,0.85)', 0.8 + Math.random() * 1.2, 26 + e * 22);
      }
      if (e > 0.45) {
        for (const [x, y] of corners) {
          if (Math.random() < 0.35 + e * 0.3) {
            this._bolt(cx, cy, x, y, 'rgba(34,211,238,0.45)', 1.1, 40 + e * 30);
          }
        }
      }
      ctx.restore();

      // core sphere
      const sphere = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
      sphere.addColorStop(0, '#ecfeff');
      sphere.addColorStop(0.35, `rgba(34,211,238,${0.85})`);
      sphere.addColorStop(1, 'rgba(8,47,73,0.95)');
      ctx.save();
      ctx.shadowBlur = 30 + e * 30;
      ctx.shadowColor = '#22d3ee';
      ctx.fillStyle = sphere;
      ctx.beginPath();
      ctx.arc(cx, cy, R * (1 + Math.sin(this.t * 3) * 0.02 * e), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // arc-reactor ring on the sphere
      ctx.strokeStyle = 'rgba(245,200,66,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.62, this.t * 2, this.t * 2 + Math.PI * 1.5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(16,185,129,0.9)';
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.42, -this.t * 3, -this.t * 3 + Math.PI * 1.2);
      ctx.stroke();

      // label
      ctx.fillStyle = '#e0f2fe';
      ctx.font = '700 11px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      const lbl = { idle: 'J.A.R.V.I.S. · STANDBY', listening: 'LISTENING', thinking: 'THINKING', speaking: 'SPEAKING' }[this.mode] || 'J.A.R.V.I.S.';
      ctx.fillText(lbl, cx, cy + R + 22);

      requestAnimationFrame((ts) => this._frame(ts));
    }
  }

  window.initPlasmaCore2D = function (canvasId) {
    const el = document.getElementById(canvasId);
    if (!el) return null;
    window.plasmaCore = new PlasmaCore(el);
    return window.plasmaCore;
  };
})();
