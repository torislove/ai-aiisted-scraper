/**
 * windows-cluster/static/holo_stage.js
 * Mark-85 4-Mode 3D Holographic Overlay (ZONE GLOBE / CLUSTER GRID / HOLO LAB)
 * + Floating Real-Data Holo-Projector Canvas Charts (Zones / Tiers / Velocity / Multi-PC Arch).
 */
(function () {
  const THEME_MAP = {
    cyan: { primary: '#22d3ee', pRgb: '34, 211, 238', secondary: '#0ea5e9', emerald: '#10b981', alert: '#f59e0b', hexP: 0x22d3ee, hexS: 0x0ea5e9, hexA: 0xf59e0b },
    gold: { primary: '#f59e0b', pRgb: '245, 158, 11', secondary: '#ef4444', emerald: '#fbbf24', alert: '#22d3ee', hexP: 0xf59e0b, hexS: 0xef4444, hexA: 0x22d3ee },
    emerald: { primary: '#10b981', pRgb: '16, 185, 129', secondary: '#22d3ee', emerald: '#34d399', alert: '#f59e0b', hexP: 0x10b981, hexS: 0x22d3ee, hexA: 0xf59e0b },
  };

  class Mark85HoloStage {
    constructor() {
      this.mode = 'CORE';
      this.themeKey = 'cyan';
      this.activeGraph = 'zones';
      this.holoShape = 'torus';
      this.latestStatus = null;
      this.latestTopo = [];
      this.velocityHist = [18, 24, 30, 28, 36, 44, 48, 52];
      this.mats = { primary: [], secondary: [], alert: [] };
      this.ready3d = false;
    }

    init(canvasId) {
      const canvas = document.getElementById(canvasId);
      if (!canvas || !window.THREE) return;
      const T = window.THREE;
      this.canvas = canvas;
      this.parent = canvas.parentElement;
      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(46, 1.5, 0.1, 100);
      this.camera.position.set(0, 1.8, 9.6);
      this.camera.lookAt(0, 0, 0);
      this.renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setClearColor(0x000000, 0);
      this.clock = new T.Clock();

      this.groups = { GLOBE: new T.Group(), CLUSTER: new T.Group(), HOLOLAB: new T.Group() };
      this._buildGlobe(T);
      this._buildCluster(T);
      this._buildHoloLab(T);
      Object.values(this.groups).forEach((g) => { g.visible = false; this.scene.add(g); });
      this.ready3d = true;
      this._resize();
      window.addEventListener('resize', () => this._resize());
      if (typeof ResizeObserver === 'function' && this.parent) new ResizeObserver(() => this._resize()).observe(this.parent);
      this._loop();
    }

    _reg(m, role = 'primary') { this.mats[role].push(m); return m; }

    _latLon(T, lat, lon, r) {
      const phi = (90 - lat) * (Math.PI / 180), th = (lon + 180) * (Math.PI / 180);
      return new T.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
    }

    _buildGlobe(T) {
      const g = this.groups.GLOBE;
      const r = 2.85;
      g.add(new T.Mesh(new T.SphereGeometry(r, 28, 20), this._reg(new T.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.25 }), 'primary')));
      g.add(new T.Mesh(new T.SphereGeometry(r * 0.96, 20, 16), new T.MeshBasicMaterial({ color: 0x030e1c, transparent: true, opacity: 0.72 })));
      this.scanRing = new T.Mesh(new T.RingGeometry(r + 0.18, r + 0.24, 56), this._reg(new T.MeshBasicMaterial({ color: 0xf59e0b, side: T.DoubleSide, transparent: true, opacity: 0.65 }), 'alert'));
      this.scanRing.rotation.x = Math.PI / 2;
      g.add(this.scanRing);
      const hubs = [[16.3067, 80.4365], [17.385, 78.4867], [12.9716, 77.5946], [19.076, 72.8777], [28.7041, 77.1025], [13.0827, 80.2707]];
      const master = this._latLon(T, 16.3067, 80.4365, r);
      this.beacons = [];
      hubs.forEach(([la, lo]) => {
        const pos = this._latLon(T, la, lo, r);
        const dot = new T.Mesh(new T.SphereGeometry(0.08, 10, 10), this._reg(new T.MeshBasicMaterial({ color: 0xf59e0b }), 'alert'));
        dot.position.copy(pos);
        g.add(dot);
        const ret = new T.Mesh(new T.RingGeometry(0.13, 0.18, 20), this._reg(new T.MeshBasicMaterial({ color: 0x22d3ee, side: T.DoubleSide, transparent: true, opacity: 0.85 }), 'primary'));
        ret.position.copy(pos).multiplyScalar(1.02);
        ret.lookAt(pos.clone().multiplyScalar(2));
        g.add(ret);
        this.beacons.push(ret);
        const mid = pos.clone().add(master).multiplyScalar(0.5).normalize().multiplyScalar(r * 1.32);
        const arc = new T.Line(new T.BufferGeometry().setFromPoints(new T.QuadraticBezierCurve3(pos, mid, master).getPoints(22)), this._reg(new T.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.48 }), 'primary'));
        g.add(arc);
      });
    }

    _buildCluster(T) {
      const g = this.groups.CLUSTER;
      this.masterTower = new T.Mesh(new T.CylinderGeometry(0.55, 0.8, 2.4, 6), this._reg(new T.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.9 }), 'primary'));
      this.masterTower.position.set(0, 0.3, 0);
      g.add(this.masterTower);
      const workers = [new T.Vector3(3.1, -0.4, 1.5), new T.Vector3(-3.1, -0.4, 1.5), new T.Vector3(0, -0.4, -3.2)];
      this.packets = [];
      workers.forEach((wp, i) => {
        const m = new T.Mesh(new T.BoxGeometry(0.95, 1.6, 0.95), this._reg(new T.MeshBasicMaterial({ color: 0x0ea5e9, wireframe: true, transparent: true, opacity: 0.82 }), 'secondary'));
        m.position.copy(wp);
        g.add(m);
        g.add(new T.Line(new T.BufferGeometry().setFromPoints([wp, this.masterTower.position]), this._reg(new T.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.45 }), 'primary')));
        const pkt = new T.Mesh(new T.SphereGeometry(0.11, 10, 10), this._reg(new T.MeshBasicMaterial({ color: 0xf59e0b }), 'alert'));
        g.add(pkt);
        this.packets.push({ mesh: pkt, from: wp, to: this.masterTower.position, phase: i * 0.33 });
      });
      this.cubes = [];
      for (let i = 0; i < 12; i++) {
        const c = new T.Mesh(new T.BoxGeometry(0.28, 0.28, 0.28), new T.MeshBasicMaterial({ color: 0xf59e0b, wireframe: true }));
        const ang = (i / 12) * Math.PI * 2;
        c.position.set(Math.cos(ang) * 2.2, 2.0 + (i % 2) * 0.35, Math.sin(ang) * 2.2);
        g.add(c);
        this.cubes.push({ mesh: c, ang, yBase: c.position.y, phase: i * 0.5 });
      }
    }

    _buildHoloLab(T) {
      this.labMesh = new T.Mesh(
        new T.TorusKnotGeometry(1.65, 0.46, 88, 14),
        this._reg(new T.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.8 }), 'primary')
      );
      this.groups.HOLOLAB.add(this.labMesh);
    }

    _resize() {
      if (!this.ready3d || !this.parent) return;
      const r = this.parent.getBoundingClientRect();
      const w = Math.max(240, r.width), h = Math.max(200, r.height);
      this.renderer.setSize(w, h, false);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }

    _loop() {
      if (this.ready3d) {
        const t = this.clock.getElapsedTime();
        if (this.groups.GLOBE.visible) {
          this.groups.GLOBE.rotation.y = t * 0.18;
          this.scanRing.rotation.z = t * 0.8;
          this.beacons.forEach((b, i) => b.scale.setScalar(1 + Math.sin(t * 4 + i) * 0.22));
        }
        if (this.groups.CLUSTER.visible) {
          this.masterTower.rotation.y = t * 0.4;
          this.packets.forEach((p) => p.mesh.position.lerpVectors(p.from, p.to, (t * 0.8 + p.phase) % 1));
          this.cubes.forEach((cb) => {
            const a = cb.ang + t * 0.4;
            cb.mesh.position.set(Math.cos(a) * 2.2, cb.yBase + Math.sin(t * 2 + cb.phase) * 0.16, Math.sin(a) * 2.2);
            cb.mesh.rotation.y = t;
            const cyc = (t * 0.4 + cb.phase) % 3;
            cb.mesh.material.color.setHex(cyc < 1 ? 0xf59e0b : cyc < 2 ? 0x22d3ee : 0x10b981);
          });
        }
        if (this.groups.HOLOLAB.visible && this.labMesh) {
          this.labMesh.rotation.y = t * 0.42;
          this.labMesh.rotation.x = Math.sin(t * 0.5) * 0.2;
        }
        if (this.mode !== 'CORE') this.renderer.render(this.scene, this.camera);
      }
      requestAnimationFrame(() => this._loop());
    }

    setMode(mode) {
      this.mode = ['CORE', 'GLOBE', 'CLUSTER', 'HOLOLAB'].includes(mode) ? mode : 'CORE';
      const pCanvas = document.getElementById('plasmaCanvas');
      const sCanvas = document.getElementById('stage3dCanvas');
      const gSvg = document.querySelector('.gear-ring-svg');
      const isCore = this.mode === 'CORE';
      if (pCanvas) pCanvas.style.display = isCore ? 'block' : 'none';
      if (gSvg) gSvg.style.opacity = isCore ? '0.72' : '0.2';
      if (sCanvas) sCanvas.style.display = isCore ? 'none' : 'block';
      if (this.groups) Object.keys(this.groups).forEach((k) => { this.groups[k].visible = (k === this.mode); });
      document.querySelectorAll('.mk85-mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === this.mode));
      if (this.mode === 'HOLOLAB') this.toggleProjector(true);
      window.SoundEngine?.playModeSwitch();
    }

    setTheme(key) {
      const t = THEME_MAP[key] || THEME_MAP.cyan;
      this.themeKey = key;
      const root = document.documentElement;
      root.style.setProperty('--cyan', t.primary);
      root.style.setProperty('--emerald', t.emerald);
      root.style.setProperty('--amber', t.alert);
      root.style.setProperty('--border', `rgba(${t.pRgb}, 0.38)`);
      this.mats.primary.forEach((m) => m.color && m.color.setHex(t.hexP));
      this.mats.secondary.forEach((m) => m.color && m.color.setHex(t.hexS));
      this.mats.alert.forEach((m) => m.color && m.color.setHex(t.hexA));
      window.plasmaCore?.setTheme?.(key);
      document.querySelectorAll('.theme-dot').forEach((d) => d.classList.toggle('active', d.dataset.theme === key));
      this.renderProjector();
      window.SoundEngine?.playModeSwitch();
    }

    toggleProjector(forceOpen) {
      const f = document.getElementById('holoProjectorFrame');
      if (!f) return;
      const show = typeof forceOpen === 'boolean' ? forceOpen : !f.classList.contains('visible');
      f.classList.toggle('visible', show);
      if (show) this.renderProjector();
    }

    setGraph(graph) {
      this.activeGraph = ['zones', 'tiers', 'velocity', 'arch'].includes(graph) ? graph : 'zones';
      document.querySelectorAll('.holo-tab-btn[data-graph]').forEach((b) => b.classList.toggle('active', b.dataset.graph === this.activeGraph));
      this.toggleProjector(true);
    }

    updateTelemetry(statusData) {
      this.latestStatus = statusData;
      const leads = Number(statusData?.summary?.total_leads || 0);
      const last = this.velocityHist[this.velocityHist.length - 1] || 0;
      if (leads > 0 && Math.abs(leads - last) > 0) {
        this.velocityHist = [...this.velocityHist.slice(-11), leads];
      }
      if (document.getElementById('holoProjectorFrame')?.classList.contains('visible')) {
        this.renderProjector();
      }
    }

    renderProjector() {
      const c = document.getElementById('holo2dCanvas');
      if (!c) return;
      const ctx = c.getContext('2d');
      const W = c.width, H = c.height;
      const th = THEME_MAP[this.themeKey] || THEME_MAP.cyan;
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = `rgba(${th.pRgb}, 0.1)`;
      for (let x = 0; x < W; x += 26) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += 26) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

      const ttl = document.getElementById('holoProjTitle');
      const st = this.latestStatus || {};

      if (this.activeGraph === 'zones') {
        if (ttl) ttl.textContent = 'HOLO-PROJECTOR // LIVE ZONE LEAD DENSITY';
        const recent = st.recent_leads || [];
        const zoneMap = {};
        recent.forEach((l) => { const z = l.zone || 'Guntur'; zoneMap[z] = (zoneMap[z] || 0) + 1; });
        const rows = Object.entries(zoneMap).slice(0, 10);
        if (!rows.length) { ctx.fillStyle = '#94a3b8'; ctx.font = '11px Consolas'; ctx.fillText('Awaiting live zone telemetry...', 18, H / 2); return; }
        const maxV = Math.max(2, ...rows.map((r) => r[1]));
        const bw = (W - 36) / rows.length - 6;
        rows.forEach(([zn, cnt], i) => {
          const h = Math.max(8, (cnt / maxV) * (H - 42));
          const x = 18 + i * (bw + 6), y = H - 22 - h;
          ctx.fillStyle = i % 3 === 0 ? th.emerald : th.primary;
          ctx.fillRect(x, y, bw, h);
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '9px Consolas';
          ctx.fillText(zn.slice(0, 7), x, H - 8);
        });
      } else if (this.activeGraph === 'tiers') {
        if (ttl) ttl.textContent = 'HOLO-PROJECTOR // 4-TIER EVENTS -> HOSPITALS WAVE';
        const cb = st.active_category_breakdown || st.state_category_breakdown || {};
        const tiers = cb.tier_summary || [];
        if (!tiers.length) { ctx.fillStyle = '#94a3b8'; ctx.font = '11px Consolas'; ctx.fillText('No active tier queue yet.', 18, H / 2); return; }
        const maxT = Math.max(10, ...tiers.map((t) => t.total || 0));
        tiers.forEach((t, i) => {
          const y = 16 + i * 35;
          ctx.fillStyle = '#e2e8f0';
          ctx.font = '10px Consolas';
          ctx.fillText(`T${t.tier} ${t.label.slice(0, 20)} (${t.done}/${t.total} · ${t.leads}L)`, 14, y + 10);
          ctx.fillStyle = 'rgba(15,23,42,0.85)';
          ctx.fillRect(14, y + 14, W - 28, 8);
          const pct = Math.min(1, (t.done + t.running * 0.5) / maxT);
          ctx.fillStyle = t.tier === 1 ? th.alert : t.tier === 2 ? th.emerald : th.primary;
          ctx.fillRect(14, y + 14, Math.max(6, (W - 28) * Math.max(0.06, pct)), 8);
        });
      } else if (this.activeGraph === 'velocity') {
        if (ttl) ttl.textContent = 'HOLO-PROJECTOR // LIVE LEADS & VECTOR GROWTH';
        const pts = this.velocityHist;
        const mn = Math.min(...pts), mx = Math.max(mn + 10, ...pts);
        ctx.beginPath();
        pts.forEach((v, i) => {
          const x = 18 + (i / Math.max(1, pts.length - 1)) * (W - 36);
          const y = H - 22 - ((v - mn) / (mx - mn)) * (H - 44);
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.strokeStyle = th.primary;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      } else if (this.activeGraph === 'arch') {
        if (ttl) ttl.textContent = 'HOLO-PROJECTOR // MULTI-PC MESH ARCHITECTURE';
        const nodes = st.nodes || [];
        ctx.strokeStyle = th.alert;
        const boxes = nodes.slice(0, 4).map((n, i) => ({
          lbl: `PC #${n.node_id} ${n.is_coordinator ? '(COORD)' : ''} · ${n.assigned_state || n.gpu_name || 'READY'}`,
          x: i === 0 ? W / 2 - 110 : 14 + (i - 1) * 140,
          y: i === 0 ? 16 : 96,
          w: i === 0 ? 220 : 128,
          h: 34,
        }));
        boxes.slice(1).forEach((b) => { ctx.beginPath(); ctx.moveTo(W / 2, 50); ctx.lineTo(b.x + b.w / 2, b.y); ctx.stroke(); });
        boxes.forEach((b, i) => {
          ctx.fillStyle = i === 0 ? `rgba(${th.pRgb}, 0.25)` : 'rgba(9,20,42,0.9)';
          ctx.fillRect(b.x, b.y, b.w, b.h);
          ctx.strokeStyle = th.primary;
          ctx.strokeRect(b.x, b.y, b.w, b.h);
          ctx.fillStyle = '#e2e8f0';
          ctx.font = '9px Consolas';
          ctx.fillText(b.lbl.slice(0, 22), b.x + 6, b.y + 20);
        });
      }
    }
  }

  window.HoloStage = new Mark85HoloStage();
})();
