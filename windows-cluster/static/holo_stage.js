/**
 * windows-cluster/static/holo_stage.js
 * Mark-85 4-Mode Hollywood 3D Stage (ZONE GLOBE / CLUSTER GRID / HOLO LAB)
 * - Mounts strictly onto the SINGLE shared THREE.Scene inside window.plasmaCore (zero duplicate WebGLRenderer).
 * - Fixed pre-allocated object pools (zero per-frame/per-SSE geometry leaks).
 * - Strict ZERO-FAKE-TELEMETRY: idle/offline rigs stop at 0 RPM & 0 packets; Globe plots ONLY live/recent SQLite coords;
 *   Holo Lab mirrors real disk manifests & training runs.
 */
(function () {
  const THEME_MAP = {
    cyan: { primary: '#22d3ee', pRgb: '34, 211, 238', secondary: '#0ea5e9', emerald: '#10b981', alert: '#f59e0b', hexP: 0x22d3ee, hexS: 0x0ea5e9, hexA: 0xf59e0b },
    gold: { primary: '#f59e0b', pRgb: '245, 158, 11', secondary: '#ef4444', emerald: '#fbbf24', alert: '#22d3ee', hexP: 0xf59e0b, hexS: 0xef4444, hexA: 0x22d3ee },
    emerald: { primary: '#10b981', pRgb: '16, 185, 129', secondary: '#22d3ee', emerald: '#34d399', alert: '#f59e0b', hexP: 0x10b981, hexS: 0x22d3ee, hexA: 0xf59e0b },
  };
  const HQ_LAT = 16.3067;
  const HQ_LNG = 80.4365;
  const MAX_PINS = 16;
  const MAX_RIGS = 8;

  class Mark85HoloStage {
    constructor() {
      this.mode = 'CORE';
      this.themeKey = 'cyan';
      this.activeGraph = 'zones';
      this.latestStatus = null;
      this.latestAiVisual = null;
      this.velocityHist = [];
      this.ready3d = false;
      this.selectedPickInfo = '';
    }

    init() {
      const pCore = window.plasmaCore;
      const T = window.THREE;
      if (!pCore || !pCore.ready3d || !T) return;
      this.pCore = pCore;
      this.T = T;
      this.groups = {
        GLOBE: new T.Group(),
        CLUSTER: new T.Group(),
        HOLOLAB: new T.Group(),
      };
      this._buildGlobe(T);
      this._buildCluster(T);
      this._buildHoloLab(T);

      pCore.registerModeGroup('GLOBE', this.groups.GLOBE, {
        pickables: this.globePickables,
        onFrame: (t) => this._frameGlobe(t),
      });
      pCore.registerModeGroup('CLUSTER', this.groups.CLUSTER, {
        pickables: this.clusterPickables,
        onFrame: (t) => this._frameCluster(t),
      });
      pCore.registerModeGroup('HOLOLAB', this.groups.HOLOLAB, {
        pickables: this.labPickables,
        onFrame: (t) => this._frameHoloLab(t),
      });
      this.ready3d = true;
    }

    _latLon(T, lat, lon, r) {
      const phi = (90 - lat) * (Math.PI / 180);
      const th = (lon + 180) * (Math.PI / 180);
      return new T.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
    }

    _buildGlobe(T) {
      const g = this.groups.GLOBE;
      this.globeSpin = new T.Group();
      g.add(this.globeSpin);
      const r = 2.62;
      this.globeRadius = r;

      this.globeMat = new T.MeshPhongMaterial({
        color: 0xffffff,
        specular: new T.Color(0x22d3ee),
        shininess: 18,
        emissive: new T.Color(0x041322),
      });
      this.globeMesh = new T.Mesh(new T.SphereGeometry(r, 48, 36), this.globeMat);
      this.globeSpin.add(this.globeMesh);

      this.globeGraticule = new T.Mesh(
        new T.SphereGeometry(r * 1.006, 24, 18),
        new T.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.14 })
      );
      this.globeSpin.add(this.globeGraticule);

      const loader = new T.TextureLoader();
      loader.load(
        '/static/vendor/earth-night.jpg',
        (tex) => {
          this.globeMat.map = tex;
          this.globeMat.needsUpdate = true;
          this.globeGraticule.material.opacity = 0.08;
        },
        undefined,
        () => {
          this.globeGraticule.material.opacity = 0.42;
          const warn = document.getElementById('globeTexWarn');
          if (warn) warn.style.display = 'inline-block';
        }
      );

      // GLSL Fresnel atmospheric rim
      this.globeAtmo = new T.Mesh(
        new T.SphereGeometry(r * 1.11, 40, 28),
        new T.ShaderMaterial({
          vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
          fragmentShader: 'varying vec3 vN; void main(){ float i = pow(max(0.0, 0.72 - dot(vN, vec3(0.0,0.0,1.0))), 2.8); gl_FragColor = vec4(0.13,0.83,0.93,1.0) * i * 1.1; }',
          side: T.BackSide, blending: T.AdditiveBlending, transparent: true, depthWrite: false,
        })
      );
      this.globeSpin.add(this.globeAtmo);

      this.orbitRing = new T.Mesh(
        new T.TorusGeometry(r * 1.24, 0.015, 8, 96),
        new T.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.45, blending: T.AdditiveBlending })
      );
      this.orbitRing.rotation.set(1.15, 0.25, 0);
      this.globeSpin.add(this.orbitRing);

      // Rotate so India (longitude ~80E) faces camera smoothly at start
      this.globeSpin.rotation.y = -2.95;

      // Pre-allocated pin & arc pool (ZERO runtime geometry leak!)
      this.globePinPool = [];
      this.globePickables = [];
      const hqVec = this._latLon(T, HQ_LAT, HQ_LNG, r);
      const pinGeo = new T.CylinderGeometry(0.025, 0.055, 0.34, 8);
      const orbGeo = new T.SphereGeometry(0.075, 10, 10);
      const ringGeo = new T.RingGeometry(0.1, 0.14, 18);

      for (let i = 0; i < MAX_PINS; i++) {
        const pinMat = new T.MeshBasicMaterial({ color: 0x10b981 });
        const orbMesh = new T.Mesh(orbGeo, pinMat);
        const pillar = new T.Mesh(pinGeo, pinMat);
        const ripple = new T.Mesh(ringGeo, new T.MeshBasicMaterial({ color: 0x22d3ee, side: T.DoubleSide, transparent: true, opacity: 0.75 }));
        const pts = [];
        for (let s = 0; s <= 20; s++) pts.push(hqVec.clone());
        const arcGeo = new T.BufferGeometry().setFromPoints(pts);
        const arcLine = new T.Line(arcGeo, new T.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.6 }));

        orbMesh.visible = pillar.visible = ripple.visible = arcLine.visible = false;
        this.globeSpin.add(orbMesh, pillar, ripple, arcLine);
        this.globePickables.push(orbMesh);
        this.globePinPool.push({ orbMesh, pillar, ripple, arcLine, arcGeo, pinMat, active: false, phase: i * 0.45 });
      }
    }

    _syncGlobePins(status) {
      const T = this.T;
      if (!T || !this.globePinPool) return;
      const r = this.globeRadius;
      const hq = this._latLon(T, HQ_LAT, HQ_LNG, r);
      const targets = [];
      const seen = new Set();

      const pushT = (lat, lng, label, kind) => {
        const la = Number(lat || 0), lo = Number(lng || 0);
        if (!Number.isFinite(la) || !Number.isFinite(lo) || (Math.abs(la) < 0.01 && Math.abs(lo) < 0.01)) return;
        const key = `${la.toFixed(2)},${lo.toFixed(2)}`;
        if (seen.has(key) || targets.length >= MAX_PINS) return;
        seen.add(key);
        targets.push({ lat: la, lng: lo, label, kind });
      };

      (status?.running_jobs || []).forEach((j) => pushT(j.lat, j.lng, `ACTIVE: ${j.zone} (${j.category}) · PC #${j.assigned_node_id || 1}`, 'active'));
      (status?.recent_leads || []).forEach((l) => {
        let rj = {};
        try { rj = JSON.parse(l.raw_json || '{}'); } catch (_) {}
        pushT(l.lat || rj.lat, l.lng || rj.lng, `LEAD: ${l.name} · ${l.zone} (${l.quality_score || 0}%)`, 'lead');
      });

      this.globePinPool.forEach((slot, idx) => {
        const tgt = targets[idx];
        if (!tgt) {
          slot.active = false;
          slot.orbMesh.visible = slot.pillar.visible = slot.ripple.visible = slot.arcLine.visible = false;
          return;
        }
        slot.active = true;
        const basePos = this._latLon(T, tgt.lat, tgt.lng, r);
        const norm = basePos.clone().normalize();
        const topPos = norm.clone().multiplyScalar(r + (tgt.kind === 'active' ? 0.36 : 0.2));

        slot.pillar.position.copy(basePos.clone().lerp(topPos, 0.5));
        slot.pillar.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), norm);
        slot.orbMesh.position.copy(topPos);
        slot.ripple.position.copy(basePos.clone().multiplyScalar(1.015));
        slot.ripple.lookAt(norm.clone().multiplyScalar(r * 2));

        const isAct = tgt.kind === 'active';
        slot.pinMat.color.setHex(isAct ? 0x10b981 : 0xf59e0b);
        slot.arcLine.material.color.setHex(isAct ? 0x10b981 : 0x22d3ee);

        const mid = basePos.clone().add(hq).multiplyScalar(0.5).normalize().multiplyScalar(r * 1.28);
        const curve = new T.QuadraticBezierCurve3(hq, mid, basePos);
        const pts = curve.getPoints(20);
        const arr = slot.arcGeo.attributes.position.array;
        for (let k = 0; k < pts.length; k++) {
          arr[k * 3] = pts[k].x;
          arr[k * 3 + 1] = pts[k].y;
          arr[k * 3 + 2] = pts[k].z;
        }
        slot.arcGeo.attributes.position.needsUpdate = true;

        slot.orbMesh.userData = {
          pickLabel: tgt.label,
          onPick: () => {
            this._setInspector(`ZONE TARGET // ${tgt.label}`);
            window.SoundEngine?.playLeadPing();
          },
        };
        slot.orbMesh.visible = slot.pillar.visible = slot.ripple.visible = true;
        slot.arcLine.visible = basePos.distanceTo(hq) > 0.12;
      });
    }

    _frameGlobe(t) {
      if (this.globeSpin) this.globeSpin.rotation.y += 0.0022;
      if (this.orbitRing) this.orbitRing.rotation.z = t * 0.25;
      (this.globePinPool || []).forEach((s) => {
        if (!s.active) return;
        const sc = 1 + Math.sin(t * 3.5 + s.phase) * 0.22;
        s.ripple.scale.setScalar(sc);
      });
    }

    _buildCluster(T) {
      const g = this.groups.CLUSTER;
      this.clusterRigPool = [];
      this.clusterPickables = [];
      const coordPos = new T.Vector3(0, 0.3, 0);

      for (let i = 0; i < MAX_RIGS; i++) {
        const root = new T.Group();
        const hitBox = new T.Mesh(new T.BoxGeometry(1.4, 2.0, 1.4), new T.MeshBasicMaterial({ visible: false }));
        root.add(hitBox);
        this.clusterPickables.push(hitBox);

        // 1. Coordinator Hex Tower Mesh
        const coordGroup = new T.Group();
        const hexMat = new T.MeshPhongMaterial({ color: 0x0e7490, emissive: 0x083344, specular: 0x67e8f9, shininess: 60, transparent: true, opacity: 0.92 });
        coordGroup.add(new T.Mesh(new T.CylinderGeometry(0.56, 0.88, 2.25, 6), hexMat));
        const coordWire = new T.Mesh(new T.CylinderGeometry(0.6, 0.92, 2.28, 6), new T.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.65 }));
        coordGroup.add(coordWire);
        const octCore = new T.Mesh(new T.OctahedronGeometry(0.36, 0), new T.MeshBasicMaterial({ color: 0xf59e0b, wireframe: true }));
        octCore.position.y = 1.45;
        coordGroup.add(octCore);
        root.add(coordGroup);

        // 2. Desktop GPU Workstation Rig
        const deskGroup = new T.Group();
        const caseMat = new T.MeshPhongMaterial({ color: 0x0f172a, specular: 0x38bdf8, shininess: 48, emissive: 0x041222 });
        deskGroup.add(new T.Mesh(new T.BoxGeometry(0.92, 1.5, 0.96), caseMat));
        const deskWireMat = new T.MeshBasicMaterial({ color: 0x10b981, wireframe: true, transparent: true, opacity: 0.72 });
        deskGroup.add(new T.Mesh(new T.BoxGeometry(0.95, 1.53, 0.99), deskWireMat));
        const fanGroup = new T.Group();
        fanGroup.position.set(0, -0.08, 0.5);
        fanGroup.add(new T.Mesh(new T.TorusGeometry(0.28, 0.032, 8, 28), new T.MeshBasicMaterial({ color: 0x22d3ee })));
        const bladeMat = new T.MeshBasicMaterial({ color: 0x10b981 });
        for (let b = 0; b < 4; b++) {
          const bl = new T.Mesh(new T.BoxGeometry(0.08, 0.44, 0.02), bladeMat);
          bl.rotation.z = (b * Math.PI) / 4;
          fanGroup.add(bl);
        }
        deskGroup.add(fanGroup);
        root.add(deskGroup);

        // 3. Hinged Laptop Rig
        const lapGroup = new T.Group();
        const lapMat = new T.MeshPhongMaterial({ color: 0x1e293b, specular: 0x67e8f9, shininess: 55 });
        const base = new T.Mesh(new T.BoxGeometry(1.18, 0.1, 0.84), lapMat);
        base.position.y = -0.35;
        lapGroup.add(base);
        const lidMat = new T.MeshBasicMaterial({ color: 0x10b981, side: T.DoubleSide, transparent: true, opacity: 0.82 });
        const lid = new T.Mesh(new T.BoxGeometry(1.18, 0.78, 0.06), lidMat);
        lid.position.set(0, 0.04, -0.4);
        lid.rotation.x = -0.26;
        lapGroup.add(lid);
        root.add(lapGroup);

        // Dual 3D Vertical Hardware Bars (CPU & RAM)
        const cpuBar = new T.Mesh(new T.BoxGeometry(0.1, 1.2, 0.1), new T.MeshBasicMaterial({ color: 0x22d3ee }));
        cpuBar.position.set(0.68, -0.6, 0.25);
        const ramBar = new T.Mesh(new T.BoxGeometry(0.1, 1.2, 0.1), new T.MeshBasicMaterial({ color: 0xf59e0b }));
        ramBar.position.set(0.84, -0.6, 0.25);
        root.add(cpuBar, ramBar);

        const floorRing = new T.Mesh(
          new T.RingGeometry(0.75, 0.9, 28),
          new T.MeshBasicMaterial({ color: 0x22d3ee, side: T.DoubleSide, transparent: true, opacity: 0.45 })
        );
        floorRing.rotation.x = -Math.PI / 2;
        floorRing.position.y = -1.05;
        root.add(floorRing);

        // Beam line + 3 pooled packets to Coordinator
        const beamPts = [];
        for (let s = 0; s <= 18; s++) beamPts.push(new T.Vector3());
        const beamGeo = new T.BufferGeometry().setFromPoints(beamPts);
        const beamLine = new T.Line(beamGeo, new T.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.25 }));
        g.add(beamLine);

        const pkts = [];
        const pktGeo = new T.SphereGeometry(0.085, 8, 8);
        for (let p = 0; p < 3; p++) {
          const pm = new T.Mesh(pktGeo, new T.MeshBasicMaterial({ color: 0x10b981 }));
          pm.visible = false;
          g.add(pm);
          pkts.push({ mesh: pm, phase: p / 3 });
        }

        root.visible = beamLine.visible = false;
        g.add(root);
        this.clusterRigPool.push({
          root, hitBox, coordGroup, octCore, coordWire, deskGroup, deskWireMat, fanGroup, bladeMat,
          lapGroup, lidMat, cpuBar, ramBar, floorRing, beamLine, beamGeo, pkts,
          coordPos, nodePos: new T.Vector3(), curve: null, node: null, active: false,
        });
      }
      this._syncClusterNodes([{ node_id: 1, is_coordinator: true, online: true, hardware: { gpu_name: 'Main Coordinator' } }]);
    }

    _syncClusterNodes(nodes, summary = {}) {
      const T = this.T;
      if (!T || !this.clusterRigPool) return;
      const list = Array.isArray(nodes) && nodes.length ? [...nodes] : [{ node_id: 1, is_coordinator: true, online: true }];
      list.sort((a, b) => (b.is_coordinator ? 1 : 0) - (a.is_coordinator ? 1 : 0) || Number(a.node_id) - Number(b.node_id));
      const workers = list.filter((n, idx) => idx > 0);
      const perPcLeads = summary?.per_pc_leads || {};

      this.clusterRigPool.forEach((slot, idx) => {
        const n = list[idx];
        if (!n) {
          slot.active = false;
          slot.node = null;
          slot.root.visible = slot.beamLine.visible = false;
          slot.pkts.forEach((p) => { p.mesh.visible = false; });
          return;
        }
        slot.active = true;
        slot.node = n;
        slot.perPcCount = Number(perPcLeads[String(n.node_id)] || 0);
        const hw = n.hardware || {};
        const isCoord = idx === 0;
        const isLap = !isCoord && hw.device_class === 'laptop';
        const isOn = Boolean(n.online || n.status === 'online');
        const lpm = Number(n.leads_per_min || 0);
        const isScraping = isOn && (lpm > 0 || Number(n.active_slots || 0) > 0 || Boolean(n.current_label));

        if (isCoord) {
          slot.nodePos.set(0, 0.25, 0);
        } else {
          const wIdx = idx - 1;
          const ang = (wIdx / Math.max(1, workers.length)) * Math.PI * 2 + 0.4;
          const rad = workers.length <= 3 ? 3.2 : 3.7;
          slot.nodePos.set(Math.cos(ang) * rad, -0.35, Math.sin(ang) * rad);
        }
        slot.root.position.copy(slot.nodePos);
        slot.root.lookAt(0, slot.nodePos.y, 0);

        slot.coordGroup.visible = isCoord;
        slot.deskGroup.visible = !isCoord && !isLap;
        slot.lapGroup.visible = isLap;

        const tint = !isOn ? 0xf43f5e : (isScraping ? 0x10b981 : 0x22d3ee);
        slot.coordWire.material.color.setHex(tint);
        slot.deskWireMat.color.setHex(tint);
        slot.bladeMat.color.setHex(isOn ? 0x10b981 : 0x64748b);
        slot.lidMat.color.setHex(tint);
        slot.floorRing.material.color.setHex(tint);
        slot.floorRing.material.opacity = isOn ? (isScraping ? 0.72 : 0.35) : 0.16;

        // Real 3D bar heights from real CPU% & RAM%
        const cpuF = isOn ? Math.max(0.08, Math.min(1.0, Number(hw.cpu_pct || 0) / 100)) : 0.04;
        const ramF = isOn ? Math.max(0.08, Math.min(1.0, Number(hw.ram_used_pct || 0) / 100)) : 0.04;
        slot.cpuBar.scale.y = cpuF;
        slot.cpuBar.position.y = -1.05 + cpuF * 0.6;
        slot.ramBar.scale.y = ramF;
        slot.ramBar.position.y = -1.05 + ramF * 0.6;

        // Curved optical fiber pipe from worker -> Coordinator
        if (!isCoord) {
          const mid = slot.nodePos.clone().add(slot.coordPos).multiplyScalar(0.5);
          mid.y += 1.15;
          slot.curve = new T.QuadraticBezierCurve3(slot.nodePos, mid, slot.coordPos);
          const pts = slot.curve.getPoints(18);
          const arr = slot.beamGeo.attributes.position.array;
          for (let k = 0; k < pts.length; k++) {
            arr[k * 3] = pts[k].x;
            arr[k * 3 + 1] = pts[k].y;
            arr[k * 3 + 2] = pts[k].z;
          }
          slot.beamGeo.attributes.position.needsUpdate = true;
          slot.beamLine.material.color.setHex(tint);
          slot.beamLine.material.opacity = !isOn ? 0.1 : (lpm > 0 ? 0.68 : 0.28);
          slot.beamLine.visible = true;
        } else {
          slot.beamLine.visible = false;
        }

        const seenTxt = !isOn && n.age_sec != null ? ` (last seen ${Math.round(n.age_sec)}s ago)` : '';
        slot.hitBox.userData = {
          pickLabel: `PC #${n.node_id} · ${hw.gpu_name || 'CPU'}${seenTxt} · Click to inspect`,
          onPick: () => {
            const stTxt = isOn ? (isScraping ? `SCRAPING (${Math.round(lpm)}/m): ${n.current_label || ''}` : 'STANDBY') : `OFFLINE${seenTxt}`;
            this._setInspector(`PC #${n.node_id} [${hw.device_class || 'pc'}] · CPU ${Math.round(hw.cpu_pct || 0)}% · RAM ${Number(hw.ram_avail_gb || 0).toFixed(1)}G free · ${slot.perPcCount.toLocaleString()} Leads · ${stTxt}`);
            window.SoundEngine?.playModeSwitch();
          },
        };
        slot.root.visible = true;
      });
    }

    _frameCluster(t) {
      (this.clusterRigPool || []).forEach((s, idx) => {
        if (!s.active || !s.node) return;
        const n = s.node;
        const hw = n.hardware || {};
        const isOn = Boolean(n.online || n.status === 'online');
        const lpm = Number(n.leads_per_min || 0);
        const cpuNorm = Number(hw.cpu_pct || 0) / 100;
        const slots = Number(n.active_slots || 0);

        // STRICT ZERO-FAKE-TELEMETRY: Fan stops cleanly at 0 RPM if node is offline!
        if (idx === 0) {
          if (isOn) s.octCore.rotation.y = t * (0.4 + slots * 0.35);
        } else if (isOn) {
          const rpmRate = 0.04 + cpuNorm * 0.25 + slots * 0.14;
          s.fanGroup.rotation.z -= rpmRate;
        }

        // STRICT ZERO-FAKE-TELEMETRY: Beam packets move ONLY when real leads_per_min > 0 on online peer
        const activeFlow = idx > 0 && isOn && lpm > 0 && s.curve;
        s.pkts.forEach((p) => {
          if (!activeFlow) {
            p.mesh.visible = false;
            return;
          }
          p.mesh.visible = true;
          const speed = Math.min(2.2, 0.28 + lpm / 90.0);
          const u = (t * speed + p.phase) % 1.0;
          s.curve.getPoint(u, p.mesh.position);
        });
      });
      this._renderClusterLabels();
    }

    _renderClusterLabels() {
      const box = document.getElementById('holoNodeLabels');
      const pCore = this.pCore;
      if (!box || !pCore || this.mode !== 'CLUSTER') return;
      const w = pCore.canvas.clientWidth || 640;
      const h = pCore.canvas.clientHeight || 360;
      const T = this.T;
      box.innerHTML = (this.clusterRigPool || []).map((s) => {
        if (!s.active || !s.node) return '';
        const v = s.nodePos.clone();
        v.y += s.coordGroup.visible ? 1.55 : 1.05;
        v.applyMatrix4(pCore.stageRoot.matrixWorld);
        v.project(pCore.camera);
        if (v.z > 1) return '';
        const sx = (v.x * 0.5 + 0.5) * w;
        const sy = (-v.y * 0.5 + 0.5) * h;
        const n = s.node;
        const hw = n.hardware || {};
        const isOn = Boolean(n.online || n.status === 'online');
        const isAct = isOn && (Number(n.leads_per_min || 0) > 0 || Number(n.active_slots || 0) > 0);
        const subTxt = !isOn
          ? `Offline (${Math.round(n.age_sec || 0)}s)`
          : (n.current_label ? n.current_label.split('·').slice(1, 3).join('·').trim().slice(0, 26) : 'Standby');
        return `<div class="holo-pc-tag ${isAct ? 'active' : ''}" style="left:${sx.toFixed(1)}px; top:${sy.toFixed(1)}px; border-color:${isOn ? '' : 'rgba(244,63,94,.7)'};">
          <b>PC #${n.node_id}</b> ${n.is_coordinator ? 'COORD' : ''} · ${String(hw.gpu_name || 'CPU').replace('NVIDIA GeForce ', '').replace('AMD Radeon ', '').slice(0, 18)}
          <div style="font-size:8.5px; color:${isAct ? '#6ee7b7' : (!isOn ? '#fda4af' : '#94a3b8')};">${subTxt} · ${Math.round(n.leads_per_min || 0)}/m · ${(s.perPcCount || 0).toLocaleString()}L</div>
        </div>`;
      }).join('');
    }

    _buildHoloLab(T) {
      const g = this.groups.HOLOLAB;
      this.labStations = [];
      this.labPickables = [];
      this.labPulsePool = [];

      const names = [
        '1. Gold Corpus (40/40/20)',
        '2. 4-Bit NF4 QLoRA (r=16)',
        '3. FP16 Weight Merge',
        '4. GGUF Quantize (Q5/Q4)',
        '5. 5% Blind Holdout Gate',
        '6. Ollama + Wi-Fi Sync',
      ];
      const pts = [];
      for (let i = 0; i < 6; i++) {
        const ang = -Math.PI * 0.72 + (i / 5) * Math.PI * 1.44;
        const pos = new T.Vector3(Math.sin(ang) * 3.15, (i % 2 === 0 ? 0.35 : -0.25), Math.cos(ang) * 2.1 - 0.3);
        pts.push(pos);

        const grp = new T.Group();
        grp.position.copy(pos);
        const coreMat = new T.MeshPhongMaterial({ color: 0x0e7490, emissive: 0x041222, specular: 0x67e8f9, shininess: 60 });
        const mesh = new T.Mesh(i === 3 ? new T.BoxGeometry(0.62, 0.62, 0.62) : new T.IcosahedronGeometry(0.42, 1), coreMat);
        const wireMat = new T.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.7 });
        const wire = new T.Mesh(i === 3 ? new T.BoxGeometry(0.76, 0.76, 0.76) : new T.IcosahedronGeometry(0.52, 1), wireMat);
        const ringMat = new T.MeshBasicMaterial({ color: 0x22d3ee, side: T.DoubleSide, transparent: true, opacity: 0.45 });
        const ring = new T.Mesh(new T.RingGeometry(0.6, 0.7, 24), ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -0.62;
        grp.add(mesh, wire, ring);
        g.add(grp);

        mesh.userData = { pickLabel: names[i], stageIdx: i };
        this.labPickables.push(mesh);
        this.labStations.push({ grp, mesh, wire, coreMat, wireMat, ringMat, pos, name: names[i], status: 'pending', pct: 0 });
      }

      const pktGeo = new T.SphereGeometry(0.065, 8, 8);
      for (let i = 0; i < 5; i++) {
        g.add(new T.Line(
          new T.BufferGeometry().setFromPoints([pts[i], pts[i + 1]]),
          new T.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.35 })
        ));
        const pm = new T.Mesh(pktGeo, new T.MeshBasicMaterial({ color: 0x10b981 }));
        pm.visible = false;
        g.add(pm);
        this.labPulsePool.push({ mesh: pm, from: pts[i], to: pts[i + 1], segIdx: i });
      }

      // 3 Concentric Quantization Footprint Rings (FP16 -> 7B-Q5_K_M -> 3B-Q4_K_M)
      this.quantRings = [
        new T.Mesh(new T.TorusGeometry(3.65, 0.025, 8, 72), new T.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.42 })),
        new T.Mesh(new T.TorusGeometry(3.95, 0.025, 8, 72), new T.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.4 })),
        new T.Mesh(new T.TorusGeometry(4.25, 0.028, 8, 72), new T.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.45 })),
      ];
      this.quantRings.forEach((r, idx) => { r.rotation.x = 1.2 + idx * 0.16; g.add(r); });
    }

    _syncHoloLabVisual(mv) {
      if (!mv || !this.labStations) return;
      this.latestAiVisual = mv;
      const pipe = mv.quantization_pipeline || [];
      const splits = mv.corpus_mix?.splits || {};
      this.labStations.forEach((st, idx) => {
        const p = pipe[idx] || {};
        st.status = String(p.status || 'pending');
        st.pct = Number(p.pct || 0);
        const col = st.status === 'done' ? 0x10b981 : (st.status === 'running' || st.status === 'ready' ? 0xf59e0b : 0x22d3ee);
        st.wireMat.color.setHex(col);
        st.ringMat.color.setHex(col);
        st.ringMat.opacity = st.status === 'done' ? 0.85 : (st.status === 'running' ? 0.9 : 0.25);
        st.mesh.userData = {
          pickLabel: `${st.name} · ${(p.status || 'PENDING').toUpperCase()} (${st.pct}%)`,
          onPick: () => {
            const detail = idx === 0
              ? `Corpus splits: ${splits.train || 0} train / ${splits.val || 0} val / ${splits.test || 0} test`
              : `${p.label || st.name} [${p.bit || ''}] · ${String(p.status || 'pending').toUpperCase()} (${st.pct}%)`;
            this._setInspector(`HOLO LAB STAGE ${idx + 1} // ${detail}`);
            window.openDrawer?.('own_model');
          },
        };
      });
    }

    _frameHoloLab(t) {
      let anyActive = false;
      (this.labStations || []).forEach((st, idx) => {
        const isDone = st.status === 'done';
        const isRun = st.status === 'running' || st.status === 'ready';
        if (isRun) anyActive = true;
        if (isRun) {
          st.wire.rotation.y = t * 1.4;
          st.mesh.rotation.y = -t * 0.9;
        } else if (isDone) {
          st.wire.rotation.y = t * 0.35 + idx * 0.3;
        }
      });
      (this.labPulsePool || []).forEach((p, idx) => {
        const st = this.labStations[idx];
        const live = st && (st.status === 'done' || st.status === 'running');
        if (!live || (!anyActive && st.status !== 'done')) {
          p.mesh.visible = false;
          return;
        }
        p.mesh.visible = true;
        p.mesh.position.lerpVectors(p.from, p.to, (t * 0.7 + idx * 0.2) % 1.0);
      });
      (this.quantRings || []).forEach((r, idx) => {
        r.rotation.z = anyActive ? t * (0.25 + idx * 0.1) * (idx % 2 ? -1 : 1) : 0;
      });
    }

    _setInspector(text) {
      this.selectedPickInfo = text;
      const el = document.getElementById('holoPickBanner');
      if (el) {
        el.textContent = text;
        el.style.display = text ? 'block' : 'none';
      }
    }

    setMode(mode) {
      this.mode = ['CORE', 'GLOBE', 'CLUSTER', 'HOLOLAB'].includes(mode) ? mode : 'CORE';
      const caOverlay = document.getElementById('coreArcsOverlay');
      const lblBox = document.getElementById('holoNodeLabels');
      const gSvg = document.querySelector('.gear-ring-svg');
      const isCore = this.mode === 'CORE';
      if (caOverlay) caOverlay.style.display = isCore ? 'grid' : 'none';
      if (gSvg) gSvg.style.opacity = isCore ? '0.68' : '0.16';
      if (lblBox) lblBox.style.display = this.mode === 'CLUSTER' ? 'block' : 'none';
      window.plasmaCore?.setStageMode?.(this.mode);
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
      this.activeGraph = ['zones', 'tiers', 'velocity', 'arch', 'ai'].includes(graph) ? graph : 'zones';
      document.querySelectorAll('.holo-tab-btn[data-graph]').forEach((b) => b.classList.toggle('active', b.dataset.graph === this.activeGraph));
      this.toggleProjector(true);
    }

    updateTelemetry(statusData) {
      this.latestStatus = statusData;
      this._syncGlobePins(statusData);
      if (Array.isArray(statusData?.nodes)) {
        this._syncClusterNodes(statusData.nodes, statusData.summary || {});
      }
      if (window._modelsVisualCache) {
        this._syncHoloLabVisual(window._modelsVisualCache);
      }
      const leads = Number(statusData?.summary?.total_leads || 0);
      const last = this.velocityHist[this.velocityHist.length - 1] || 0;
      if (leads > 0 && leads !== last) {
        this.velocityHist = [...this.velocityHist.slice(-14), leads];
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
        recent.forEach((l) => { const z = l.zone || ''; if (z) zoneMap[z] = (zoneMap[z] || 0) + 1; });
        const rows = Object.entries(zoneMap).slice(0, 9);
        if (!rows.length) { ctx.fillStyle = '#94a3b8'; ctx.font = '10px Consolas'; ctx.fillText('Awaiting live zone telemetry...', 14, H / 2); return; }
        const maxV = Math.max(2, ...rows.map((r) => r[1]));
        const bw = (W - 28) / rows.length - 5;
        rows.forEach(([zn, cnt], i) => {
          const h = Math.max(8, (cnt / maxV) * (H - 36));
          const x = 14 + i * (bw + 5), y = H - 18 - h;
          ctx.fillStyle = i % 3 === 0 ? th.emerald : th.primary;
          ctx.fillRect(x, y, bw, h);
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '8.5px Consolas';
          ctx.fillText(zn.slice(0, 6), x, H - 6);
        });
      } else if (this.activeGraph === 'tiers') {
        if (ttl) ttl.textContent = 'HOLO-PROJECTOR // 4-TIER EVENTS -> HOSPITALS';
        const tiers = (st.active_category_breakdown || st.state_category_breakdown || {}).tier_summary || [];
        if (!tiers.length) { ctx.fillStyle = '#94a3b8'; ctx.font = '10px Consolas'; ctx.fillText('No active tier queue.', 14, H / 2); return; }
        const maxT = Math.max(10, ...tiers.map((t) => t.total || 0));
        tiers.forEach((t, i) => {
          const y = 14 + i * 32;
          ctx.fillStyle = '#e2e8f0';
          ctx.font = '9.5px Consolas';
          ctx.fillText(`T${t.tier} ${t.label.slice(0, 18)} (${t.done}/${t.total} · ${t.leads}L)`, 12, y + 9);
          ctx.fillStyle = 'rgba(15,23,42,0.85)';
          ctx.fillRect(12, y + 13, W - 24, 7);
          const pct = Math.min(1, (t.done + t.running * 0.5) / maxT);
          ctx.fillStyle = t.tier === 1 ? th.alert : t.tier === 2 ? th.emerald : th.primary;
          ctx.fillRect(12, y + 13, Math.max(4, (W - 24) * pct), 7);
        });
      } else if (this.activeGraph === 'velocity') {
        if (ttl) ttl.textContent = 'HOLO-PROJECTOR // REAL LEADS GROWTH';
        const pts = this.velocityHist;
        if (pts.length < 2) { ctx.fillStyle = '#94a3b8'; ctx.font = '10px Consolas'; ctx.fillText(`Leads: ${(st.summary?.total_leads || 0).toLocaleString()} (sampling real deltas...)`, 12, H / 2); return; }
        const mn = Math.min(...pts), mx = Math.max(mn + 5, ...pts);
        ctx.beginPath();
        pts.forEach((v, i) => {
          const x = 14 + (i / (pts.length - 1)) * (W - 28);
          const y = H - 18 - ((v - mn) / (mx - mn)) * (H - 36);
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.strokeStyle = th.primary;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      } else if (this.activeGraph === 'arch') {
        if (ttl) ttl.textContent = 'HOLO-PROJECTOR // CONNECTED PCs MESH';
        const nodes = st.nodes || [];
        if (!nodes.length) { ctx.fillStyle = '#94a3b8'; ctx.font = '10px Consolas'; ctx.fillText('Awaiting cluster nodes...', 14, H / 2); return; }
        const perPc = st.summary?.per_pc_leads || {};
        nodes.slice(0, 4).forEach((n, i) => {
          const hw = n.hardware || {};
          const y = 10 + i * 31;
          const isOn = Boolean(n.online || n.status === 'online');
          ctx.fillStyle = isOn ? 'rgba(9,24,48,0.92)' : 'rgba(30,14,22,0.85)';
          ctx.fillRect(10, y, W - 20, 26);
          ctx.strokeStyle = isOn ? (n.active_slots ? th.emerald : th.primary) : '#f43f5e';
          ctx.strokeRect(10, y, W - 20, 26);
          ctx.fillStyle = '#e2e8f0';
          ctx.font = 'bold 9px Consolas';
          ctx.fillText(`PC#${n.node_id} ${isOn ? 'ON' : 'OFF'} · ${(hw.gpu_name || 'CPU').slice(0, 14)} · ${Math.round(n.leads_per_min || 0)}/m · ${(perPc[String(n.node_id)] || 0)}L`, 14, y + 11);
          ctx.fillStyle = n.active_slots ? '#6ee7b7' : '#94a3b8';
          ctx.font = '8.5px Consolas';
          ctx.fillText(`CPU ${Math.round(hw.cpu_pct || 0)}% | RAM ${Number(hw.ram_avail_gb || 0).toFixed(1)}G | ${(n.current_label || (isOn ? 'Standby' : 'Offline')).slice(0, 28)}`, 14, y + 21);
        });
      } else if (this.activeGraph === 'ai') {
        if (ttl) ttl.textContent = 'HOLO-PROJECTOR // REAL AI MODELS & CORPUS';
        const mv = this.latestAiVisual || window._modelsVisualCache || {};
        const splits = mv.corpus_mix?.splits || {};
        const acc = (st.training_metrics || []).length ? Number(st.training_metrics[st.training_metrics.length - 1].val_acc || 0).toFixed(1) : 'IDLE';
        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 9.5px Consolas';
        ctx.fillText(`Gold Corpus: ${splits.train || 0}T / ${splits.val || 0}V / ${splits.test || 0} Test`, 12, 22);
        const inv = (mv.models_inventory || []).slice(0, 3);
        inv.forEach((m, idx) => {
          const y = 36 + idx * 28;
          ctx.fillStyle = m.hot ? th.emerald : th.primary;
          ctx.fillText(`${m.name.slice(0, 22)} [${m.quant}] · ${m.size_gb} GB · ${m.status}`, 12, y + 10);
        });
        ctx.fillStyle = '#fcd34d';
        ctx.fillText(`Brain: ${st.selected_brain || '--'} · Val Acc: ${acc}${acc === 'IDLE' ? '' : '%'}`, 12, H - 10);
      }
    }
  }

  window.HoloStage = new Mark85HoloStage();
})();
