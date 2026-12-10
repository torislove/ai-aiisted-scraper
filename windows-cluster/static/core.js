/**
 * static/core.js
 * Unified Hollywood Three.js (WebGL) Stage + J.A.R.V.I.S. Mark-85 Arc-Reactor Core.
 * - Runs ONE single WebGLRenderer shared by NEURAL CORE, ZONE GLOBE, CLUSTER GRID & HOLO LAB
 *   (prevents browser multi-WebGL context loss / blank viewport).
 * - Adds 3-point holographic lighting, radar floor grid + shockwave rings, scroll-zoom,
 *   inertial drag-to-orbit, 3D Raycaster hover tooltip & click interaction across all 4 modes.
 */
(function () {
  const MODE_ENERGY = { idle: 0.28, listening: 0.58, thinking: 0.88, speaking: 1.08 };
  const MODE_CAM = {
    CORE: { y: 0.4, z: 8.1 },
    GLOBE: { y: 0.45, z: 8.6 },
    CLUSTER: { y: 2.05, z: 9.8 },
    HOLOLAB: { y: 0.95, z: 9.7 },
  };

  class Plasma3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.parent = canvas.parentElement;
      this.ready3d = true;
      this.mode = 'idle';
      this.stageMode = 'CORE';
      this.energy = 0.28;
      this.target = 0.28;
      this.boost = 0;
      this.t = 0;
      this.zoom = 1.0;
      this.targetZoom = 1.0;
      this.contextLost = false;
      this._lastRenderMs = 0;
      this.mouse = { x: 0, y: 0 };
      this.ndc = { x: 99, y: 99 };
      this.drag = { on: false, x: 0, y: 0, sx: 0, sy: 0, rx: 0, ry: 0, moved: 0 };
      this.extModes = {};
      this.pickHandler = null;

      const T = window.THREE;
      this.THREE = T;
      this.raycaster = new T.Raycaster();
      this.renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.renderer.setClearColor(0x000000, 0);
      canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); this.contextLost = true; }, false);
      canvas.addEventListener('webglcontextrestored', () => { this.contextLost = false; this._resize(); }, false);

      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(46, 1.5, 0.1, 140);
      this.camera.position.set(0, 0.4, 8.1);
      this.camera.lookAt(0, 0, 0);

      this.stageRoot = new T.Group();
      this.scene.add(this.stageRoot);
      this.coreGroup = new T.Group();
      this.stageRoot.add(this.coreGroup);

      this._buildLights();
      this._buildFloorRadar();
      this._buildCore();
      this._buildRings();
      this._buildParticles();
      this._buildBolts();
      this._buildNodes();
      this._buildLabels();
      this._bindInput();
      this._resize();

      window.addEventListener('resize', () => this._resize());
      if (typeof ResizeObserver === 'function' && this.parent) {
        new ResizeObserver(() => this._resize()).observe(this.parent);
      }
      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);
    }

    _buildLights() {
      const T = this.THREE;
      this.scene.add(new T.AmbientLight(0x164e63, 1.05));
      const key = new T.DirectionalLight(0xa5f3fc, 1.45);
      key.position.set(5, 8, 7);
      this.scene.add(key);
      const rim = new T.PointLight(0x10b981, 1.65, 28);
      rim.position.set(-5, 3, -4);
      this.scene.add(rim);
      const warm = new T.PointLight(0xf59e0b, 1.15, 22);
      warm.position.set(4, -2, 5);
      this.scene.add(warm);
    }

    _buildFloorRadar() {
      const T = this.THREE;
      this.floorGroup = new T.Group();
      this.floorGroup.position.y = -2.35;
      const polar = new T.PolarGridHelper(5.6, 12, 6, 48, 0x0e7490, 0x083344);
      polar.material.transparent = true;
      polar.material.opacity = 0.34;
      this.floorGroup.add(polar);

      this.shockRing = new T.Mesh(
        new T.RingGeometry(0.45, 0.62, 48),
        new T.MeshBasicMaterial({ color: 0x22d3ee, side: T.DoubleSide, transparent: true, opacity: 0.0, blending: T.AdditiveBlending })
      );
      this.shockRing.rotation.x = -Math.PI / 2;
      this.shockRing.position.y = 0.03;
      this.shockLife = 0;
      this.floorGroup.add(this.shockRing);

      this.sweepArc = new T.Mesh(
        new T.RingGeometry(3.8, 3.87, 48, 1, 0, Math.PI * 0.45),
        new T.MeshBasicMaterial({ color: 0x10b981, side: T.DoubleSide, transparent: true, opacity: 0.45, blending: T.AdditiveBlending })
      );
      this.sweepArc.rotation.x = -Math.PI / 2;
      this.floorGroup.add(this.sweepArc);
      this.scene.add(this.floorGroup);
    }

    _buildCore() {
      const T = this.THREE;
      this.coreMat = new T.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uEnergy: { value: 0.3 },
          uPrimary: { value: new T.Color(0x22d3ee) },
          uAccent: { value: new T.Color(0xf5c842) },
        },
        vertexShader: `
          varying vec3 vN; varying vec3 vP; uniform float uTime; uniform float uEnergy;
          void main(){
            vN = normalize(normalMatrix * normal); vP = position;
            float d = sin(position.x*5.2+uTime*2.2)*sin(position.y*4.5+uTime*1.8)*sin(position.z*6.0+uTime*2.5);
            vec3 p = position + normal * d * 0.055 * uEnergy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0);
          }`,
        fragmentShader: `
          varying vec3 vN; varying vec3 vP; uniform float uTime; uniform float uEnergy;
          uniform vec3 uPrimary; uniform vec3 uAccent;
          void main(){
            float fres = pow(1.0 - max(dot(vN, vec3(0.0,0.0,1.0)), 0.0), 2.1);
            float plasma = 0.5 + 0.5*sin(vP.x*9.0+uTime*2.4)*sin(vP.y*8.0-uTime*1.9)*sin(vP.z*10.0+uTime*3.1);
            vec3 col = mix(uPrimary * 0.14, uPrimary, 0.38 + plasma * 0.52);
            col = mix(col, uAccent, smoothstep(0.76, 1.0, plasma) * uEnergy * 0.65);
            col += uPrimary * fres * (0.95 + uEnergy * 1.1);
            gl_FragColor = vec4(col, 0.96);
          }`,
        transparent: true,
      });
      this.core = new T.Mesh(new T.SphereGeometry(1.18, 96, 96), this.coreMat);
      this.core.userData = { pickLabel: 'J.A.R.V.I.S. Neural Reactor Core (Click for Live Voice Briefing)' };
      this.coreGroup.add(this.core);

      this.halo = new T.Mesh(
        new T.SphereGeometry(1.62, 48, 48),
        new T.ShaderMaterial({
          uniforms: { uEnergy: { value: 0.3 }, uGlow: { value: new T.Color(0x22d3ee) } },
          vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
          fragmentShader: 'varying vec3 vN; uniform float uEnergy; uniform vec3 uGlow; void main(){ float i = pow(max(0.0, 0.76 - dot(vN, vec3(0.0,0.0,1.0))), 3.0); gl_FragColor = vec4(uGlow, 1.0) * i * (0.85 + uEnergy*1.45); }',
          side: T.BackSide, blending: T.AdditiveBlending, transparent: true, depthWrite: false,
        })
      );
      this.coreGroup.add(this.halo);

      this.inner = new T.Mesh(
        new T.IcosahedronGeometry(0.65, 1),
        new T.MeshBasicMaterial({ color: 0xf5c842, wireframe: true, transparent: true, opacity: 0.88 })
      );
      this.coreGroup.add(this.inner);
    }

    _buildRings() {
      const T = this.THREE;
      this.rings = [];
      const specs = [
        { r: 1.9, c: 0x22d3ee, rx: 1.15, ry: 0.0, s: 0.55 },
        { r: 2.38, c: 0xf5c842, rx: 0.35, ry: 1.0, s: -0.42 },
        { r: 2.86, c: 0x10b981, rx: 0.82, ry: -0.72, s: 0.32 },
        { r: 3.3, c: 0x38bdf8, rx: -0.5, ry: 0.65, s: -0.22 },
      ];
      specs.forEach((sp, idx) => {
        const m = new T.Mesh(
          new T.TorusGeometry(sp.r, idx === 1 ? 0.018 : 0.013, 8, 160),
          new T.MeshBasicMaterial({ color: sp.c, transparent: true, opacity: 0.72, blending: T.AdditiveBlending })
        );
        m.rotation.set(sp.rx, sp.ry, 0);
        m.userData = sp;
        this.coreGroup.add(m);
        this.rings.push(m);
      });
    }

    _buildParticles() {
      const T = this.THREE;
      const n = 850;
      const pos = new Float32Array(n * 3);
      this.pData = [];
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const r = 1.9 + ((i * 0.6180339887) % 1) * 3.0;
        const th = i * 2.3999632297;
        const ph = Math.acos(1 - 2 * u);
        this.pData.push({ r, th, ph, s: 0.12 + ((i * 0.3819660113) % 1) * 0.55 });
        pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
        pos[i * 3 + 1] = r * Math.cos(ph) * 0.72;
        pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      this.pGeo = geo;
      this.points = new T.Points(
        geo,
        new T.PointsMaterial({ color: 0x67e8f9, size: 0.038, transparent: true, opacity: 0.86, blending: T.AdditiveBlending, depthWrite: false })
      );
      this.stageRoot.add(this.points);
    }

    _buildNodes() {
      const T = this.THREE;
      this.nodes = [];
      this.synapseLines = [];
      const spots = [
        [-3.5, 1.85, 0.2], [3.5, 1.85, 0.2],
        [-3.5, -1.65, 0.2], [3.5, -1.65, 0.2],
        [0, 2.55, -0.7], [0, -2.1, -0.7],
      ];
      spots.forEach((p, i) => {
        const m = new T.Mesh(
          new T.IcosahedronGeometry(0.15, 1),
          new T.MeshBasicMaterial({ color: i % 2 ? 0xf5c842 : 0x22d3ee, transparent: true, opacity: 0.92, blending: T.AdditiveBlending })
        );
        m.position.set(...p);
        this.coreGroup.add(m);
        this.nodes.push(m);
        const geo = new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0, 0), new T.Vector3(...p)]);
        const ln = new T.Line(
          geo,
          new T.LineBasicMaterial({ color: i % 2 ? 0x10b981 : 0x22d3ee, transparent: true, opacity: 0.25, blending: T.AdditiveBlending })
        );
        this.coreGroup.add(ln);
        this.synapseLines.push(ln);
      });
    }

    _buildBolts() {
      const T = this.THREE;
      this.bolts = [];
      const SEG = 14;
      for (let i = 0; i < 24; i++) {
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(new Float32Array(SEG * 3), 3));
        const line = new T.Line(
          geo,
          new T.LineBasicMaterial({ color: i % 4 === 0 ? 0xf5c842 : 0xa5f3fc, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false })
        );
        line.userData = { life: 0, seg: SEG };
        this.coreGroup.add(line);
        this.bolts.push(line);
      }
    }

    _fireBolt(bolt, toNode, seedIdx = 0) {
      const T = this.THREE;
      const SEG = bolt.userData.seg;
      const a = seedIdx * 2.3999632 + this.t * 1.7;
      const b = seedIdx * 1.137 + this.t * 0.9;
      const dir = new T.Vector3(Math.cos(a) * Math.cos(b), Math.sin(b) * 0.8, Math.sin(a) * Math.cos(b)).normalize();
      const start = dir.clone().multiplyScalar(1.16);
      const end = toNode ? toNode.position.clone() : dir.clone().multiplyScalar(2.4 + (seedIdx % 4) * 0.35 + this.energy * 1.2);
      const arr = bolt.geometry.attributes.position.array;
      const delta = end.clone().sub(start);
      const len = delta.length();
      for (let i = 0; i < SEG; i++) {
        const f = i / (SEG - 1);
        const wave = Math.sin(i * 2.7 + this.t * 18 + seedIdx) * Math.sin(Math.PI * f);
        const jag = wave * (0.28 + this.energy * 0.35) * (len / 4);
        arr[i * 3] = start.x + delta.x * f + jag * 0.7;
        arr[i * 3 + 1] = start.y + delta.y * f + jag * 0.5;
        arr[i * 3 + 2] = start.z + delta.z * f - jag * 0.7;
      }
      bolt.geometry.attributes.position.needsUpdate = true;
      bolt.userData.life = 1;
    }

    triggerEventArc(role = 'lead') {
      this.pulse(role === 'train' ? 0.75 : 0.5);
      const col = role === 'train' ? 0xf5c842 : 0x10b981;
      for (let k = 0; k < 4; k++) {
        const idx = Math.floor((this.t * 13 + k) % this.bolts.length);
        const bolt = this.bolts[idx];
        if (!bolt) continue;
        bolt.material.color.setHex(col);
        const targetNode = this.nodes[(idx + k) % this.nodes.length];
        this._fireBolt(bolt, targetNode, idx + k);
      }
    }

    _buildLabels() {
      if (!this.parent) return;
      let el = document.getElementById('coreLabel');
      if (!el) {
        el = document.createElement('div');
        el.id = 'coreLabel';
        el.style.cssText = 'position:absolute;left:0;right:0;bottom:34px;text-align:center;font:700 10.5px Orbitron,Segoe UI,sans-serif;letter-spacing:.14em;color:#a5f3fc;text-shadow:0 0 8px #22d3ee;pointer-events:none;z-index:5;';
        this.parent.appendChild(el);
      }
      this.label = el;
      let tip = document.getElementById('holoPickTip');
      if (!tip) {
        tip = document.createElement('div');
        tip.id = 'holoPickTip';
        tip.style.cssText = 'display:none;position:fixed;z-index:80;pointer-events:none;background:rgba(2,10,24,.94);border:1px solid #22d3ee;border-radius:6px;padding:4px 8px;font:600 10px JetBrains Mono,monospace;color:#e0f2fe;box-shadow:0 0 14px rgba(34,211,238,.35);';
        document.body.appendChild(tip);
      }
      this.hoverTip = tip;
    }

    _bindInput() {
      const c = this.canvas;
      c.style.cursor = 'grab';
      window.addEventListener('pointermove', (e) => {
        if (!this.parent) return;
        const r = this.parent.getBoundingClientRect();
        this.mouse.x = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2;
        this.mouse.y = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2;
        this.ndc.x = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
        this.ndc.y = -((e.clientY - r.top) / Math.max(1, r.height)) * 2 + 1;
        if (this.drag.on) {
          this.drag.moved = Math.hypot(e.clientX - this.drag.x, e.clientY - this.drag.y);
          this.drag.ry = this.drag.sy + (e.clientX - this.drag.x) * 0.0065;
          this.drag.rx = Math.max(-0.85, Math.min(0.85, this.drag.sx + (e.clientY - this.drag.y) * 0.0055));
          if (this.hoverTip) this.hoverTip.style.display = 'none';
          return;
        }
        this._updateHover(e.clientX, e.clientY, r);
      });
      c.addEventListener('pointerdown', (e) => {
        this.drag = { on: true, x: e.clientX, y: e.clientY, rx: this.drag.rx, ry: this.drag.ry, sx: this.drag.rx, sy: this.drag.ry, moved: 0 };
        c.style.cursor = 'grabbing';
      });
      window.addEventListener('pointerup', (e) => {
        if (!this.drag.on) return;
        const wasClick = this.drag.moved < 6;
        this.drag.on = false;
        c.style.cursor = 'grab';
        if (wasClick && e.target === c) this._handleClick();
      });
      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.targetZoom = Math.max(0.62, Math.min(1.6, this.targetZoom + (e.deltaY > 0 ? 0.08 : -0.08)));
      }, { passive: false });
      c.addEventListener('dblclick', () => {
        this.drag.rx = 0;
        this.drag.ry = 0;
        this.targetZoom = 1.0;
        this.pulse(0.75);
      });
    }

    _getPickTargets() {
      if (this.stageMode === 'CORE') return [this.core];
      const ext = this.extModes[this.stageMode];
      return ext && Array.isArray(ext.pickables) ? ext.pickables : [];
    }

    _updateHover(cx, cy, rect) {
      if (!this.hoverTip) return;
      if (cx < rect.left || cx > rect.right || cy < rect.top || cy > rect.bottom) {
        this.hoverTip.style.display = 'none';
        return;
      }
      const targets = this._getPickTargets();
      if (!targets.length) {
        this.hoverTip.style.display = 'none';
        return;
      }
      this.raycaster.setFromCamera(this.ndc, this.camera);
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length && hits[0].object?.userData?.pickLabel) {
        this.hoverTip.textContent = hits[0].object.userData.pickLabel;
        this.hoverTip.style.left = (cx + 14) + 'px';
        this.hoverTip.style.top = (cy + 14) + 'px';
        this.hoverTip.style.display = 'block';
        this.canvas.style.cursor = 'pointer';
      } else {
        this.hoverTip.style.display = 'none';
        this.canvas.style.cursor = 'grab';
      }
    }

    _handleClick() {
      const targets = this._getPickTargets();
      if (targets.length) {
        this.raycaster.setFromCamera(this.ndc, this.camera);
        const hits = this.raycaster.intersectObjects(targets, false);
        if (hits.length) {
          const obj = hits[0].object;
          this.pulse(0.85);
          if (typeof obj.userData?.onPick === 'function') {
            obj.userData.onPick(obj.userData);
            return;
          }
          if (this.stageMode === 'CORE' && typeof window.jarvisSpeakReactorBrief === 'function') {
            window.jarvisSpeakReactorBrief();
            return;
          }
        }
      }
      if (this.stageMode === 'CORE' && typeof window.jarvisSpeakReactorBrief === 'function') {
        this.pulse(0.65);
        window.jarvisSpeakReactorBrief();
      }
    }

    registerModeGroup(name, group, opts = {}) {
      group.visible = (this.stageMode === name);
      this.stageRoot.add(group);
      this.extModes[name] = {
        group,
        onFrame: opts.onFrame || null,
        pickables: opts.pickables || [],
      };
    }

    setModePickables(name, pickables) {
      if (this.extModes[name]) this.extModes[name].pickables = pickables || [];
    }

    setStageMode(mode) {
      this.stageMode = ['CORE', 'GLOBE', 'CLUSTER', 'HOLOLAB'].includes(mode) ? mode : 'CORE';
      this.coreGroup.visible = (this.stageMode === 'CORE');
      Object.entries(this.extModes).forEach(([k, v]) => {
        v.group.visible = (k === this.stageMode);
      });
      this.drag.rx = 0;
      this.drag.ry = 0;
      this.targetZoom = 1.0;
      if (this.label) this.label.style.display = (this.stageMode === 'CORE') ? 'block' : 'none';
      if (this.hoverTip) this.hoverTip.style.display = 'none';
      this.pulse(0.65);
    }

    _resize() {
      if (!this.parent) return;
      const r = this.parent.getBoundingClientRect();
      const w = Math.max(240, r.width), h = Math.max(200, r.height);
      this.renderer.setSize(w, h, false);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }

    setMode(mode) {
      this.mode = mode || 'idle';
      this.target = MODE_ENERGY[this.mode] ?? 0.28;
    }

    setTheme(key) {
      const map = {
        cyan: { p: 0x22d3ee, a: 0xf5c842, s: 0x67e8f9 },
        gold: { p: 0xf59e0b, a: 0xef4444, s: 0xfcd34d },
        emerald: { p: 0x10b981, a: 0x22d3ee, s: 0x6ee7b7 },
      };
      const t = map[key] || map.cyan;
      if (this.coreMat?.uniforms?.uPrimary) this.coreMat.uniforms.uPrimary.value.setHex(t.p);
      if (this.coreMat?.uniforms?.uAccent) this.coreMat.uniforms.uAccent.value.setHex(t.a);
      if (this.halo?.material?.uniforms?.uGlow) this.halo.material.uniforms.uGlow.value.setHex(t.p);
      if (this.points?.material) this.points.material.color.setHex(t.s);
      if (this.inner?.material) this.inner.material.color.setHex(t.a);
      if (this.shockRing?.material) this.shockRing.material.color.setHex(t.p);
    }

    pulse(a = 0.6) {
      this.boost = Math.min(1.4, this.boost + a);
      this.shockLife = 1.0;
    }

    updateLiveState(d) {
      const jobs = d?.summary?.jobs || {};
      const running = d?.running_jobs || [];
      const paused = Boolean(d?.summary?.cluster_paused);
      const metrics = d?.training_metrics || [];
      const latestAcc = metrics.length ? Number(metrics[metrics.length - 1].val_acc || 0).toFixed(1) : null;
      const totalLeads = Number(d?.summary?.total_leads || 0).toLocaleString();
      const onlineCnt = (d?.nodes || []).filter((n) => n.online || n.status === 'online').length;
      if (paused) {
        this.liveLabel = `CLUSTER PAUSED · ${totalLeads} LEADS SAVED`;
        this.target = Math.max(0.15, MODE_ENERGY[this.mode] || 0.2);
      } else if (running.length > 0) {
        const r0 = running[0];
        this.liveLabel = `SCRAPING LIVE · ${r0.zone || r0.state} · ${(r0.category || '').slice(0, 24)} · ${onlineCnt} PC`;
        if (this.mode === 'idle') this.target = 0.74;
      } else if (jobs.pending > 0) {
        this.liveLabel = `ORCHESTRATING · ${totalLeads} LEADS · ACC ${latestAcc || '--'}%`;
        if (this.mode === 'idle') this.target = 0.5;
      } else {
        this.liveLabel = `NEURAL CORE READY · ${totalLeads} LEADS`;
      }
      this.liveTraining = Boolean(metrics.length);
    }

    _loop(nowMs) {
      requestAnimationFrame(this._loop);
      if (document.hidden || this.contextLost) return;
      const now = nowMs || performance.now();
      if (this._lastRenderMs && (now - this._lastRenderMs) < 32.0) return;
      this._lastRenderMs = now;

      this.t += 0.032;
      this.energy += (this.target - this.energy) * 0.1;
      this.boost *= 0.88;
      this.zoom += (this.targetZoom - this.zoom) * 0.12;
      const audioBoost = window.SoundEngine?.getReactiveLevel ? window.SoundEngine.getReactiveLevel(this.t) * 0.85 : 0;
      const e = Math.min(1.65, this.energy + this.boost + audioBoost);

      const camGoal = MODE_CAM[this.stageMode] || MODE_CAM.CORE;
      const rAspect = this.parent ? Math.max(0.7, this.parent.clientWidth / Math.max(1, this.parent.clientHeight)) : 1.5;
      const aspectBoost = Math.max(1, 1.45 / rAspect);
      this.camera.position.y += (camGoal.y - this.camera.position.y) * 0.1;
      this.camera.position.z += (camGoal.z * this.zoom * aspectBoost - this.camera.position.z) * 0.1;
      this.camera.lookAt(0, 0, 0);

      // Floor radar + event-only shockwave
      if (this.sweepArc) this.sweepArc.rotation.z = -this.t * (0.45 + e * 0.25);
      if (this.shockRing && this.shockLife > 0.01) {
        this.shockLife *= 0.88;
        const sc = 1 + (1 - this.shockLife) * 8.5;
        this.shockRing.scale.set(sc, sc, 1);
        this.shockRing.material.opacity = this.shockLife * 0.65;
      } else if (this.shockRing) {
        this.shockRing.material.opacity = 0;
      }

      // Depth particle starfield
      const pos = this.pGeo.attributes.position.array;
      for (let i = 0; i < this.pData.length; i++) {
        const d = this.pData[i];
        d.th += d.s * 0.008 * (0.65 + e * 1.1);
        pos[i * 3] = d.r * Math.sin(d.ph) * Math.cos(d.th);
        pos[i * 3 + 1] = d.r * Math.cos(d.ph) * 0.72;
        pos[i * 3 + 2] = d.r * Math.sin(d.ph) * Math.sin(d.th);
      }
      this.pGeo.attributes.position.needsUpdate = true;
      this.points.material.size = 0.032 + e * 0.022;

      if (this.stageMode === 'CORE') {
        this.coreMat.uniforms.uTime.value = this.t;
        this.coreMat.uniforms.uEnergy.value = e;
        this.halo.material.uniforms.uEnergy.value = e;
        this.core.scale.setScalar(1 + Math.sin(this.t * 2.4) * 0.018 * (0.4 + e));
        this.inner.rotation.x += 0.014 + e * 0.018;
        this.inner.rotation.y += 0.018 + e * 0.022;
        this.inner.material.opacity = 0.56 + Math.min(0.42, e * 0.34);

        this.rings.forEach((m) => {
          m.rotation.z += m.userData.s * 0.026 * (0.55 + e);
          m.rotation.x += 0.002 * (0.4 + e);
          m.material.opacity = 0.44 + Math.min(0.5, e * 0.38);
        });

        // STRICT ZERO-FAKE-TELEMETRY: bolts decay naturally; ignite ONLY on real voice audio FFT or SSE event pulses
        if (audioBoost > 0.08) {
          const bVoice = this.bolts[Math.floor((this.t * 12) % this.bolts.length)];
          if (bVoice && bVoice.userData.life <= 0.1) {
            bVoice.material.color.setHex(0x22d3ee);
            this._fireBolt(bVoice, this.nodes[Math.floor(this.t * 3) % this.nodes.length], Math.floor(this.t * 10));
          }
        }
        this.bolts.forEach((b) => {
          const u = b.userData;
          if (u.life > 0) {
            u.life = Math.max(0, u.life - 0.12);
            b.material.opacity = u.life * 0.92;
          } else {
            b.material.opacity = 0;
          }
        });
        this.nodes.forEach((n, i) => {
          n.scale.setScalar(1 + e * 0.25);
          n.rotation.y = this.t * (0.7 + i * 0.1);
        });
        (this.synapseLines || []).forEach((ln) => {
          ln.material.opacity = 0.16 + Math.min(0.45, e * 0.28);
        });
        const names = { idle: this.liveLabel || 'J.A.R.V.I.S. · NEURAL CORE', listening: 'LISTENING', thinking: 'THINKING', speaking: 'SPEAKING' };
        if (this.label) this.label.textContent = (this.mode === 'idle' && this.liveLabel) ? this.liveLabel : (names[this.mode] || 'J.A.R.V.I.S.');
      } else {
        const ext = this.extModes[this.stageMode];
        if (ext && typeof ext.onFrame === 'function') ext.onFrame(this.t, e, this);
      }

      this.stageRoot.rotation.y += (this.drag.ry + this.mouse.x * 0.2 - this.stageRoot.rotation.y) * 0.1;
      this.stageRoot.rotation.x += (this.drag.rx + this.mouse.y * 0.1 - this.stageRoot.rotation.x) * 0.1;
      this.stageRoot.position.y = Math.sin(this.t * 0.8) * 0.03;

      this.renderer.render(this.scene, this.camera);
    }
  }

  window.initPlasmaCore = function (canvasId) {
    const el = document.getElementById(canvasId);
    if (!el) return null;
    try {
      if (!window.THREE) throw new Error('THREE missing');
      window.plasmaCore = new Plasma3D(el);
      return window.plasmaCore;
    } catch (err) {
      console.warn('3D core unavailable, using 2D fallback:', err && err.message);
      return typeof window.initPlasmaCore2D === 'function' ? window.initPlasmaCore2D(canvasId) : null;
    }
  };
})();
