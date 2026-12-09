/**
 * static/globe.js
 * Photorealistic 3D NASA Satellite Earth Globe powered by locally cached globe.gl + Three.js WebGL.
 * Displays real Earth-at-Night city lights / Blue Marble Day imagery, sovereign hub markers,
 * pulsing target ripples, and real-time plasma arcs from HQ to live zone coordinates.
 */
(function () {
  const HUBS = [
    { code: 'IN', label: 'INDIA HQ · Hyderabad / Delhi / Bengaluru', lat: 17.385, lng: 78.486, size: 0.65, color: '#10b981' },
    { code: 'IN_BLR', label: 'Bengaluru Tech Corridor', lat: 12.971, lng: 77.594, size: 0.45, color: '#22d3ee' },
    { code: 'IN_DEL', label: 'Delhi NCR Hub', lat: 28.613, lng: 77.209, size: 0.5, color: '#22d3ee' },
    { code: 'IN_BOM', label: 'Mumbai Commercial Hub', lat: 19.076, lng: 72.877, size: 0.45, color: '#22d3ee' },
    { code: 'US', label: 'USA · Dallas / Austin / NY', lat: 32.776, lng: -96.797, size: 0.5, color: '#38bdf8' },
    { code: 'GB', label: 'UK · London', lat: 51.507, lng: -0.127, size: 0.45, color: '#38bdf8' },
    { code: 'AU', label: 'AUSTRALIA · Sydney', lat: -33.868, lng: 151.209, size: 0.45, color: '#38bdf8' },
    { code: 'AE', label: 'UAE · Dubai / Abu Dhabi', lat: 25.204, lng: 55.270, size: 0.45, color: '#f59e0b' },
    { code: 'SG', label: 'Singapore', lat: 1.352, lng: 103.819, size: 0.3, color: '#94a3b8' },
    { code: 'DE', label: 'Germany · Berlin', lat: 52.520, lng: 13.405, size: 0.3, color: '#94a3b8' },
    { code: 'CA', label: 'Canada · Toronto', lat: 43.653, lng: -79.383, size: 0.3, color: '#94a3b8' }
  ];

  class RealSatelliteGlobe {
    constructor(containerEl) {
      this.container = containerEl;
      this.arcs = [];
      this.rings = [];
      this.points = [...HUBS];
      this.globe = null;
      this._init();
    }

    _init() {
      if (typeof window.Globe !== 'function') {
        this.container.innerHTML = '<div style="padding:24px; color:#22d3ee; font-family:monospace;">3D Earth Globe awaiting WebGL context.</div>';
        return;
      }
      const rect = this.container.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width || 620));
      const h = Math.max(280, Math.floor(rect.height || 420));

      const g = window.Globe()(this.container)
        .width(w)
        .height(h)
        .backgroundColor('rgba(0,0,0,0)')
        .globeImageUrl('/static/vendor/earth-night.jpg')
        .atmosphereColor('#22d3ee')
        .atmosphereAltitude(0.22)
        .pointsData(this.points)
        .pointLat('lat')
        .pointLng('lng')
        .pointAltitude((d) => (d.size || 0.3) * 0.25)
        .pointRadius((d) => d.size || 0.35)
        .pointColor((d) => d.color || '#10b981')
        .pointLabel((d) => `<div style="background:#040814;border:1px solid #22d3ee;padding:4px 8px;border-radius:6px;font-size:11px;color:#e2e8f0;">${d.label}</div>`)
        .arcsData(this.arcs)
        .arcStartLat('startLat')
        .arcStartLng('startLng')
        .arcEndLat('endLat')
        .arcEndLng('endLng')
        .arcColor(() => ['#10b981', '#22d3ee'])
        .arcDashLength(0.45)
        .arcDashGap(0.2)
        .arcDashAnimateTime(1400)
        .arcStroke(0.65)
        .ringsData(this.rings)
        .ringLat('lat')
        .ringLng('lng')
        .ringColor(() => (t) => `rgba(16, 185, 129, ${1 - t})`)
        .ringMaxRadius(4.2)
        .ringPropagationSpeed(2.8)
        .ringRepeatPeriod(900);

      g.pointOfView({ lat: 21.0, lng: 78.5, altitude: 1.85 }, 800);
      const ctrl = g.controls();
      if (ctrl) {
        ctrl.autoRotate = true;
        ctrl.autoRotateSpeed = 0.45;
        ctrl.enableDamping = true;
      }
      this.globe = g;

      const onResize = () => {
        if (!this.globe) return;
        const r = this.container.getBoundingClientRect();
        if (r.width > 120 && r.height > 120) {
          this.globe.width(Math.floor(r.width)).height(Math.floor(r.height));
        }
      };
      window.addEventListener('resize', onResize);
      if (typeof ResizeObserver === 'function') {
        new ResizeObserver(onResize).observe(this.container);
      }
    }

    setTheme(mode) {
      if (!this.globe) return;
      const img = mode === 'day' ? '/static/vendor/earth-blue-marble.jpg' : '/static/vendor/earth-night.jpg';
      this.globe.globeImageUrl(img);
    }

    focusCountry(lat, lng, altitude = 1.45) {
      if (!this.globe) return;
      this.globe.pointOfView({ lat, lng, altitude }, 1000);
    }

    firePulse(lat, lng, label) {
      if (!this.globe || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return;
      const now = Date.now();
      this.arcs.push({
        startLat: 17.385,
        startLng: 78.486,
        endLat: lat,
        endLng: lng,
        label: label || '',
        createdAt: now
      });
      this.rings.push({ lat, lng, createdAt: now });
      if (this.arcs.length > 18) this.arcs.shift();
      if (this.rings.length > 12) this.rings.shift();
      this.globe.arcsData([...this.arcs]);
      this.globe.ringsData([...this.rings]);
    }
  }

  window.initCyberGlobe = function (containerId) {
    const el = document.getElementById(containerId);
    return el ? new RealSatelliteGlobe(el) : null;
  };
})();
