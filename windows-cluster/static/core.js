/**
 * static/core.js
 * Three.js (WebGL) J.A.R.V.I.S. Van de Graaff / arc-reactor plasma core.
 * - Fresnel plasma sphere + inner wireframe icosahedron + gyroscopic rings
 * - Live Tesla lightning bolts to orbital telemetry nodes, 700 orbiting energy particles
 * - Energy follows J.A.R.V.I.S. state (idle/listening/thinking/speaking) and live cluster pulses
 * - Pointer parallax + drag-to-orbit. Falls back to the 2D canvas core if WebGL/THREE is unavailable.
 */
(function () {
  const MODE_ENERGY = { idle: 0.28, listening: 0.55, thinking: 0.85, speaking: 1.05 };

  class Plasma3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.parent = canvas.parentElement;
      this.mode = 'idle';
      this.energy = 0.28;
      this.target = 0.28;
      this.boost = 0;
      this.t = 0;
      this.mouse = { x: 0, y: 0 };
      this.drag = { on: false, x: 0, y: 0, rx: 0, ry: 0 };

      const THREE = window.THREE;
      this.THREE = THREE;
      this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setClearColor(0x000000, 0);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
      this.camera.position.set(0, 0.4, 8.2);
      this.group = new THREE.Group();
      this.scene.add(this.group);

      this._buildCore();
      this._buildRings();
      this._buildParticles();
      this._buildBolts();
      this._buildNodes();
      this._buildLabel();
      this._resize();

      window.addEventListener('resize', () => this._resize());
      if (typeof ResizeObserver === 'function') new ResizeObserver(() => this._resize()).observe(this.parent);
      window.addEventListener('pointermove', (e) => {
        const r = this.parent.getBoundingClientRect();
        this.mouse.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
        this.mouse.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
        if (this.drag.on) {
          this.drag.ry = this.drag.sy + (e.clientX - this.drag.x) * 0.006;
          this.drag.rx = this.drag.sx + (e.clientY - this.drag.y) * 0.006;
        }
      });
      canvas.addEventListener('pointerdown', (e) => {
        this.drag = { on: true, x: e.clientX, y: e.clientY, rx: this.drag.rx, ry: this.drag.ry, sx: this.drag.rx, sy: this.drag.ry };
        this.pulse(0.5);
      });
      window.addEventListener('pointerup', () => { this.drag.on = false; });
      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);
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
            float d = sin(position.x*5.0+uTime*2.0)*sin(position.y*4.0+uTime*1.7)*sin(position.z*6.0+uTime*2.3);
            vec3 p = position + normal * d * 0.05 * uEnergy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0);
          }`,
        fragmentShader: `
          varying vec3 vN; varying vec3 vP; uniform float uTime; uniform float uEnergy;
          uniform vec3 uPrimary; uniform vec3 uAccent;
          void main(){
            float fres = pow(1.0 - max(dot(vN, vec3(0.0,0.0,1.0)), 0.0), 2.2);
            float plasma = 0.5 + 0.5*sin(vP.x*9.0+uTime*2.4) * sin(vP.y*8.0-uTime*1.9) * sin(vP.z*10.0+uTime*3.1);
            vec3 deep = uPrimary * 0.16;
            vec3 col = mix(deep, uPrimary, 0.35 + plasma*0.55);
            col = mix(col, uAccent, smoothstep(0.78,1.0,plasma)*uEnergy*0.6);
            col += uPrimary * fres * (0.9 + uEnergy);
            gl_FragColor = vec4(col, 0.96);
          }`,
        transparent: true,
      });
      this.core = new T.Mesh(new T.SphereGeometry(1.15, 96, 96), this.coreMat);
      this.group.add(this.core);

      this.halo = new T.Mesh(
        new T.SphereGeometry(1.55, 48, 48),
        new T.ShaderMaterial({
          uniforms: { uEnergy: { value: 0.3 } },
          vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
          fragmentShader: 'varying vec3 vN; uniform float uEnergy; void main(){ float i = pow(0.72 - dot(vN, vec3(0.0,0.0,1.0)), 3.0); gl_FragColor = vec4(0.13,0.83,0.93,1.0) * i * (0.8 + uEnergy*1.4); }',
          side: T.BackSide, blending: T.AdditiveBlending, transparent: true, depthWrite: false,
        })
      );
      this.group.add(this.halo);

      this.inner = new T.Mesh(
        new T.IcosahedronGeometry(0.62, 1),
        new T.MeshBasicMaterial({ color: 0xf5c842, wireframe: true, transparent: true, opacity: 0.85 })
      );
      this.group.add(this.inner);
    }

    _buildRings() {
      const T = this.THREE;
      this.rings = [];
      const specs = [
        { r: 1.9, c: 0x22d3ee, rx: 1.2, ry: 0.0, s: 0.5 },
        { r: 2.35, c: 0xf5c842, rx: 0.3, ry: 1.0, s: -0.38 },
        { r: 2.8, c: 0x10b981, rx: 0.8, ry: -0.7, s: 0.28 },
      ];
      specs.forEach((sp) => {
        const m = new T.Mesh(
          new T.TorusGeometry(sp.r, 0.012, 8, 160),
          new T.MeshBasicMaterial({ color: sp.c, transparent: true, opacity: 0.7, blending: T.AdditiveBlending })
        );
        m.rotation.set(sp.rx, sp.ry, 0);
        m.userData = sp;
        this.group.add(m);
        this.rings.push(m);
      });
    }

    _buildParticles() {
      const T = this.THREE;
      const n = 700;
      const pos = new Float32Array(n * 3);
      this.pData = [];
      for (let i = 0; i < n; i++) {
        const r = 1.9 + Math.random() * 2.6;
        const th = Math.random() * Math.PI * 2;
        const ph = Math.acos(2 * Math.random() - 1);
        this.pData.push({ r, th, ph, s: 0.1 + Math.random() * 0.5 });
        pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
        pos[i * 3 + 1] = r * Math.cos(ph) * 0.7;
        pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      this.pGeo = geo;
      this.points = new T.Points(
        geo,
        new T.PointsMaterial({ color: 0x67e8f9, size: 0.035, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false })
      );
      this.group.add(this.points);
    }

    _buildNodes() {
      const T = this.THREE;
      this.nodes = [];
      this.synapseLines = [];
      const spots = [
        [-3.6, 1.9, 0.2], [3.6, 1.9, 0.2],
        [-3.6, -1.7, 0.2], [3.6, -1.7, 0.2],
        [0, 2.5, -0.8], [0, -2.3, -0.8],
      ];
      spots.forEach((p, i) => {
        const m = new T.Mesh(
          new T.IcosahedronGeometry(0.14, 1),
          new T.MeshBasicMaterial({ color: i % 2 ? 0xf5c842 : 0x22d3ee, transparent: true, opacity: 0.92, blending: T.AdditiveBlending })
        );
        m.position.set(...p);
        this.group.add(m);
        this.nodes.push(m);
        const geo = new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0, 0), new T.Vector3(...p)]);
        const ln = new T.Line(
          geo,
          new T.LineBasicMaterial({ color: i % 2 ? 0x10b981 : 0x22d3ee, transparent: true, opacity: 0.24, blending: T.AdditiveBlending })
        );
        this.group.add(ln);
        this.synapseLines.push(ln);
      });
    }

    _buildBolts() {
      const T = this.THREE;
      this.bolts = [];
      const SEG = 14;
      for (let i = 0; i < 22; i++) {
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(new Float32Array(SEG * 3), 3));
        const line = new T.Line(
          geo,
          new T.LineBasicMaterial({ color: i % 5 === 0 ? 0xf5c842 : 0xa5f3fc, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false })
        );
        line.userData = { life: 0, seg: SEG };
        this.group.add(line);
        this.bolts.push(line);
      }
    }

    _fireBolt(bolt, toNode) {
      const T = this.THREE;
      const SEG = bolt.userData.seg;
      const dir = new T.Vector3(Math.random() - 0.5, (Math.random() - 0.5) * 0.9, Math.random() - 0.5).normalize();
      const start = dir.clone().multiplyScalar(1.12);
      const end = toNode
        ? toNode.position.clone()
        : dir.clone().multiplyScalar(2.4 + Math.random() * (1.8 + this.energy * 1.6));
      const arr = bolt.geometry.attributes.position.array;
      const delta = end.clone().sub(start);
      const len = delta.length();
      for (let i = 0; i < SEG; i++) {
        const f = i / (SEG - 1);
        const jag = Math.sin(Math.PI * f) * (0.35 + this.energy * 0.45) * (len / 4);
        arr[i * 3] = start.x + delta.x * f + (Math.random() - 0.5) * jag;
        arr[i * 3 + 1] = start.y + delta.y * f + (Math.random() - 0.5) * jag;
        arr[i * 3 + 2] = start.z + delta.z * f + (Math.random() - 0.5) * jag;
      }
      bolt.geometry.attributes.position.needsUpdate = true;
      bolt.userData.life = 1;
    }

    _buildLabel() {
      let el = document.getElementById('coreLabel');
      if (!el) {
        el = document.createElement('div');
        el.id = 'coreLabel';
        el.style.cssText = 'position:absolute;left:0;right:0;bottom:8px;text-align:center;font:700 11px Segoe UI,sans-serif;letter-spacing:.14em;color:#a5f3fc;text-shadow:0 0 8px #22d3ee;pointer-events:none;';
        this.parent.appendChild(el);
      }
      this.label = el;
    }

    _resize() {
      const r = this.parent.getBoundingClientRect();
      const w = Math.max(240, r.width), h = Math.max(200, r.height);
      this.renderer.setSize(w, h, false);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.camera.aspect = w / h;
      this.camera.position.z = 8.2 * Math.max(1, 1.5 / Math.max(0.6, w / h));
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
      if (this.points?.material) this.points.material.color.setHex(t.s);
      if (this.inner?.material) this.inner.material.color.setHex(t.a);
    }

    pulse(a = 0.6) {
      this.boost = Math.min(1.3, this.boost + a);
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
        this.liveLabel = `SCRAPING LIVE · ${r0.zone || r0.state} · ${(r0.category || '').slice(0, 26)} · ${onlineCnt} PC`;
        if (this.mode === 'idle') this.target = 0.72;
      } else if (jobs.pending > 0) {
        this.liveLabel = `ORCHESTRATING · ${totalLeads} LEADS · ACC ${latestAcc || '--'}%`;
        if (this.mode === 'idle') this.target = 0.48;
      } else {
        this.liveLabel = `NEURAL CORE READY · ${totalLeads} LEADS`;
      }
      this.liveTraining = Boolean(metrics.length);
    }

    _loop() {
      this.t += 0.016;
      this.energy += (this.target - this.energy) * 0.06;
      this.boost *= 0.93;
      const audioBoost = window.SoundEngine?.getReactiveLevel ? window.SoundEngine.getReactiveLevel(this.t) * 0.85 : 0;
      const e = Math.min(1.65, this.energy + this.boost + audioBoost);

      this.coreMat.uniforms.uTime.value = this.t;
      this.coreMat.uniforms.uEnergy.value = e;
      this.halo.material.uniforms.uEnergy.value = e;
      const sc = 1 + Math.sin(this.t * 3.2) * 0.02 * (0.5 + e);
      this.core.scale.setScalar(sc);
      this.inner.rotation.x += 0.012 + e * 0.02;
      this.inner.rotation.y += 0.016 + e * 0.025;
      this.inner.material.opacity = 0.55 + Math.min(0.45, e * 0.35);

      this.rings.forEach((m) => {
        m.rotation.z += m.userData.s * 0.02 * (0.6 + e);
        m.rotation.x += 0.0015 * (0.5 + e);
        m.material.opacity = 0.45 + Math.min(0.5, e * 0.4);
      });

      const pos = this.pGeo.attributes.position.array;
      for (let i = 0; i < this.pData.length; i++) {
        const d = this.pData[i];
        d.th += d.s * 0.006 * (0.7 + e * 1.6);
        pos[i * 3] = d.r * Math.sin(d.ph) * Math.cos(d.th);
        pos[i * 3 + 1] = d.r * Math.cos(d.ph) * 0.7;
        pos[i * 3 + 2] = d.r * Math.sin(d.ph) * Math.sin(d.th);
      }
      this.pGeo.attributes.position.needsUpdate = true;
      this.points.material.size = 0.03 + e * 0.025;

      // lightning: spawn rate follows energy; node arcs when energetic
      this.bolts.forEach((b) => {
        const u = b.userData;
        if (u.life > 0) {
          u.life -= 0.09;
          b.material.opacity = Math.max(0, u.life) * 0.95;
        } else if (Math.random() < 0.05 + e * 0.22) {
          const toNode = e > 0.5 && Math.random() < 0.35 ? this.nodes[Math.floor(Math.random() * this.nodes.length)] : null;
          this._fireBolt(b, toNode);
        }
      });
      this.nodes.forEach((n, i) => {
        n.scale.setScalar(1 + Math.sin(this.t * 4 + i) * 0.25 + e * 0.35);
        n.rotation.y = this.t * (1 + i * 0.15);
      });
      (this.synapseLines || []).forEach((ln, i) => {
        ln.material.opacity = 0.14 + Math.max(0, Math.sin(this.t * 3.5 + i * 1.1)) * (0.28 + e * 0.3);
      });

      // camera parallax + drag orbit
      this.group.rotation.y += (this.drag.ry + this.mouse.x * 0.35 - this.group.rotation.y) * 0.05;
      this.group.rotation.x += (this.drag.rx + this.mouse.y * 0.18 - this.group.rotation.x) * 0.05;
      this.group.position.y = Math.sin(this.t * 0.9) * 0.06;

      const names = { idle: this.liveLabel || 'J.A.R.V.I.S. · NEURAL CORE', listening: 'LISTENING', thinking: 'THINKING', speaking: 'SPEAKING' };
      this.label.textContent = (this.mode === 'idle' && this.liveLabel) ? this.liveLabel : (names[this.mode] || 'J.A.R.V.I.S.');

      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(this._loop);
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
