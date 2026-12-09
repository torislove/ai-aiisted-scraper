/**
 * static/globe.js
 * Zero-dependency 60fps 3D Interactive Spinning Earth Globe for the Cyber-Command Deck.
 * Renders glowing sovereign hubs, stylized 3D continent lattices, drag-to-spin,
 * and live pulsing laser arcs whenever leads arrive from active PCs/Mobiles.
 */
(function () {
  const HUBS = [
    { code: 'IN', label: 'INDIA (HQ · HYD)', lat: 17.38, lng: 78.48, color: '#10b981', primary: true },
    { code: 'US', label: 'USA (DAL)', lat: 32.77, lng: -96.79, color: '#38bdf8', primary: true },
    { code: 'GB', label: 'UK (LON)', lat: 51.50, lng: -0.12, color: '#38bdf8', primary: true },
    { code: 'AU', label: 'AUS (SYD)', lat: -33.86, lng: 151.20, color: '#38bdf8', primary: true },
    { code: 'AE', label: 'UAE (DXB)', lat: 25.20, lng: 55.27, color: '#38bdf8', primary: true },
    { code: 'CA', label: 'CAN', lat: 43.65, lng: -79.38, color: '#64748b' },
    { code: 'DE', label: 'DEU', lat: 52.52, lng: 13.40, color: '#64748b' },
    { code: 'FR', label: 'FRA', lat: 48.85, lng: 2.35, color: '#64748b' },
    { code: 'SG', label: 'SGP', lat: 1.35, lng: 103.82, color: '#64748b' },
    { code: 'NZ', label: 'NZL', lat: -36.85, lng: 174.76, color: '#64748b' },
    { code: 'IE', label: 'IRL', lat: 53.35, lng: -6.26, color: '#64748b' }
  ];

  // Compact continent outline rings [lat, lng] for crisp dark-earth cyber hologram
  const CONTINENTS = [
    // India + Eurasia / SE Asia
    [[8,77],[22,69],[24,62],[30,48],[41,29],[48,14],[58,5],[68,20],[70,60],[68,110],[62,165],[50,142],[36,129],[22,114],[10,105],[2,103],[16,96],[22,89],[14,80],[8,77]],
    // North America
    [[14,-87],[20,-105],[32,-117],[49,-124],[60,-150],[70,-160],[71,-120],[62,-92],[52,-56],[41,-70],[25,-80],[21,-97],[14,-87]],
    // South America
    [[11,-74],[5,-52],[-5,-35],[-23,-43],[-40,-62],[-54,-69],[-42,-74],[-18,-71],[-4,-81],[11,-74]],
    // Africa
    [[35,-5],[33,10],[31,32],[12,44],[2,45],[-16,40],[-34,20],[-22,14],[5,9],[5,-9],[16,-17],[35,-5]],
    // Australia
    [[-12,131],[-16,145],[-28,153],[-38,145],[-34,115],[-22,114],[-12,131]]
  ];

  class CyberGlobe {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.rotLng = -78 * (Math.PI / 180); // Start facing India!
      this.rotLat = 0.28;
      this.dragging = false;
      this.lastX = 0;
      this.lastY = 0;
      this.arcs = [];
      this.pings = [];
      this.stars = Array.from({ length: 90 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: Math.random() * 1.4 + 0.3,
        a: Math.random() * 0.6 + 0.2
      }));
      this._bindEvents();
      this._resize();
      window.addEventListener('resize', () => this._resize());
      requestAnimationFrame(() => this._frame());
    }

    _resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.w = Math.max(260, Math.floor(rect.width));
      this.h = Math.max(240, Math.floor(rect.height));
      this.canvas.width = this.w * dpr;
      this.canvas.height = this.h * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    _bindEvents() {
      this.canvas.addEventListener('pointerdown', (e) => {
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      });
      window.addEventListener('pointerup', () => { this.dragging = false; });
      window.addEventListener('pointermove', (e) => {
        if (!this.dragging) return;
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.rotLng += dx * 0.007;
        this.rotLat = Math.max(-1.1, Math.min(1.1, this.rotLat + dy * 0.007));
      });
    }

    firePulse(lat, lng, label) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return;
      const now = performance.now();
      this.pings.push({ lat, lng, label: label || '', t0: now, dur: 2200 });
      // Origin from Hyderabad HQ / nearest active hub
      this.arcs.push({ lat1: 17.38, lng1: 78.48, lat2: lat, lng2: lng, t0: now, dur: 1600 });
      if (this.pings.length > 35) this.pings.shift();
      if (this.arcs.length > 20) this.arcs.shift();
    }

    _project(latDeg, lngDeg, radius, cx, cy, alt = 1.0) {
      const phi = (latDeg * Math.PI) / 180;
      const lam = (lngDeg * Math.PI) / 180 + this.rotLng;
      const cosPhi = Math.cos(phi);
      const x0 = cosPhi * Math.sin(lam);
      const y0 = Math.sin(phi);
      const z0 = cosPhi * Math.cos(lam);

      const cosT = Math.cos(this.rotLat);
      const sinT = Math.sin(this.rotLat);
      const y1 = y0 * cosT - z0 * sinT;
      const z1 = y0 * sinT + z0 * cosT;

      return {
        x: cx + x0 * radius * alt,
        y: cy - y1 * radius * alt,
        z: z1,
        visible: z1 > -0.08
      };
    }

    _frame() {
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;
      const now = performance.now();
      if (!this.dragging) this.rotLng += 0.0022;

      ctx.clearRect(0, 0, w, h);

      // Subtle stars
      for (const s of this.stars) {
        ctx.fillStyle = `rgba(148,163,184,${s.a * (0.6 + 0.4 * Math.sin(now * 0.002 + s.x * 10))})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      const cx = w * 0.5;
      const cy = h * 0.5;
      const radius = Math.min(w, h) * 0.41;

      // Outer atmospheric glow
      const halo = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius * 1.18);
      halo.addColorStop(0, 'rgba(16, 185, 129, 0.04)');
      halo.addColorStop(0.82, 'rgba(14, 165, 233, 0.14)');
      halo.addColorStop(1, 'rgba(5, 9, 20, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.18, 0, Math.PI * 2);
      ctx.fill();

      // Earth sphere core
      const sphereGrad = ctx.createRadialGradient(cx - radius * 0.25, cy - radius * 0.25, radius * 0.1, cx, cy, radius);
      sphereGrad.addColorStop(0, '#0f233c');
      sphereGrad.addColorStop(0.65, '#071224');
      sphereGrad.addColorStop(1, '#030812');
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Graticule grid
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.09)';
      ctx.lineWidth = 0.7;
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.beginPath();
        let started = false;
        for (let lng = -180; lng <= 180; lng += 6) {
          const p = this._project(lat, lng, radius, cx, cy);
          if (p.z > 0) {
            if (!started) { ctx.moveTo(p.x, p.y); started = true; } else { ctx.lineTo(p.x, p.y); }
          } else {
            started = false;
          }
        }
        ctx.stroke();
      }
      for (let lng = -180; lng < 180; lng += 30) {
        ctx.beginPath();
        let started = false;
        for (let lat = -84; lat <= 84; lat += 6) {
          const p = this._project(lat, lng, radius, cx, cy);
          if (p.z > 0) {
            if (!started) { ctx.moveTo(p.x, p.y); started = true; } else { ctx.lineTo(p.x, p.y); }
          } else {
            started = false;
          }
        }
        ctx.stroke();
      }

      // Continents holographic lattice
      for (const poly of CONTINENTS) {
        ctx.beginPath();
        let started = false;
        for (const pt of poly) {
          const p = this._project(pt[0], pt[1], radius, cx, cy);
          if (p.z > 0) {
            if (!started) { ctx.moveTo(p.x, p.y); started = true; } else { ctx.lineTo(p.x, p.y); }
          } else {
            started = false;
          }
        }
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Active laser arcs
      this.arcs = this.arcs.filter((a) => now - a.t0 < a.dur);
      for (const a of this.arcs) {
        const prog = (now - a.t0) / a.dur;
        const p1 = this._project(a.lat1, a.lng1, radius, cx, cy);
        const p2 = this._project(a.lat2, a.lng2, radius, cx, cy);
        if (p1.z > -0.2 || p2.z > -0.2) {
          const mx = (p1.x + p2.x) * 0.5;
          const my = (p1.y + p2.y) * 0.5 - radius * 0.32;
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
          ctx.strokeStyle = `rgba(16, 185, 129, ${(1 - prog) * 0.85})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }

      // Live zone ping ripples
      this.pings = this.pings.filter((g) => now - g.t0 < g.dur);
      for (const g of this.pings) {
        const prog = (now - g.t0) / g.dur;
        const p = this._project(g.lat, g.lng, radius, cx, cy);
        if (p.z > 0) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3 + prog * 18, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(16, 185, 129, ${1 - prog})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // Sovereign Hubs
      for (const hub of HUBS) {
        const p = this._project(hub.lat, hub.lng, radius, cx, cy);
        if (p.z <= 0) continue;
        ctx.fillStyle = hub.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, hub.primary ? 3.8 : 2.3, 0, Math.PI * 2);
        ctx.fill();
        if (hub.primary) {
          ctx.font = '700 9.5px monospace';
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(hub.code, p.x + 6, p.y + 3);
        }
      }

      requestAnimationFrame(() => this._frame());
    }
  }

  window.initCyberGlobe = function (canvasId) {
    const el = document.getElementById(canvasId);
    return el ? new CyberGlobe(el) : null;
  };
})();
