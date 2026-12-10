/**
 * windows-cluster/static/sfx.js
 * Procedural Web Audio Sci-Fi Sound Engine + Live Audio Frequency Visualizer.
 * Zero external MP3 assets required; runs cleanly offline on Chrome/Edge.
 */
(function () {
  class StarkSoundEngine {
    constructor() {
      this.ctx = null;
      this.analyser = null;
      this.freqData = null;
      this.ttsAnalyser = null;
      this.ttsFreqData = null;
      this.ttsSource = null;
      this.micStream = null;
      this.enabled = true;
    }

    stopPlayback() {
      if (this.ttsSource) {
        try { this.ttsSource.stop(); } catch (_) {}
        this.ttsSource = null;
      }
    }

    async playAudioBytes(arrayBuf, onEnd) {
      try {
        const ctx = this._ensureCtx();
        if (!ctx) return false;
        if (ctx.state === 'suspended') {
          try { await ctx.resume(); } catch (_) {}
        }
        if (ctx.state !== 'running') {
          return false;
        }
        this.stopPlayback();
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        if (!this.ttsAnalyser) {
          this.ttsAnalyser = ctx.createAnalyser();
          this.ttsAnalyser.fftSize = 64;
          this.ttsFreqData = new Uint8Array(this.ttsAnalyser.frequencyBinCount);
        }
        src.connect(this.ttsAnalyser);
        this.ttsAnalyser.connect(ctx.destination);
        this.ttsSource = src;
        let finished = false;
        const finishOnce = () => {
          if (finished) return;
          finished = true;
          clearTimeout(guardTimer);
          if (this.ttsSource === src) this.ttsSource = null;
          if (typeof onEnd === 'function') onEnd();
        };
        const guardMs = Math.max(4000, Math.ceil((decoded.duration || 5) * 1000) + 2500);
        const guardTimer = setTimeout(finishOnce, guardMs);
        src.onended = finishOnce;
        src.start(0);
        return true;
      } catch (_) {
        return false;
      }
    }

    _ensureCtx() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    async unlock() {
      const ctx = this._ensureCtx();
      if (!ctx) return false;
      if (ctx.state === 'suspended') {
        try { await ctx.resume(); } catch (_) {}
      }
      return ctx.state === 'running';
    }

    playTone(fStart, fEnd, durSec, wave = 'sine', vol = 0.06) {
      if (!this.enabled) return;
      try {
        const ctx = this._ensureCtx();
        if (!ctx) return;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(fStart, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(Math.max(24, fEnd), ctx.currentTime + durSec);
        gain.gain.setValueAtTime(vol, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durSec);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + durSec);
      } catch (_) {}
    }

    playBoot() {
      if (!this.ctx && !window.jarvisUI?.audioUnlocked) return;
      this.playTone(180, 720, 0.42, 'sine', 0.065);
      setTimeout(() => this.playTone(540, 1080, 0.32, 'triangle', 0.045), 170);
    }
    playModeSwitch() { this.playTone(440, 900, 0.12, 'sine', 0.05); }
    playScrapeLaunch() {
      this.playTone(260, 520, 0.11, 'sawtooth', 0.035);
      setTimeout(() => this.playTone(520, 1040, 0.16, 'sine', 0.055), 95);
    }
    playZoneSplit() {
      this.playTone(760, 480, 0.09, 'triangle', 0.045);
      setTimeout(() => this.playTone(960, 1280, 0.09, 'sine', 0.035), 65);
    }
    playLeadPing() { this.playTone(1120, 1480, 0.05, 'sine', 0.02); }
    playMicOn() { this.playTone(620, 980, 0.1, 'sine', 0.05); }

    attachMicStream(stream) {
      this.releaseMicStream();
      try {
        const ctx = this._ensureCtx();
        if (!ctx || !stream) return;
        this.micSource = ctx.createMediaStreamSource(stream);
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 64;
        this.micSource.connect(this.analyser);
        this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      } catch (_) {}
    }

    releaseMicStream() {
      try { if (this.micSource) this.micSource.disconnect(); } catch (_) {}
      this.micSource = null;
      this.analyser = null;
    }

    getMicRms() {
      if (!this.analyser || !this.freqData) return 0;
      this.analyser.getByteFrequencyData(this.freqData);
      let sum = 0;
      for (let i = 0; i < this.freqData.length; i++) sum += this.freqData[i];
      return Math.min(1, (sum / this.freqData.length) / 140);
    }

    async enableMicAnalyser() {
      // No-op compat shim: callers share a single MediaStream via attachMicStream(stream).
      this._ensureCtx();
    }

    getReactiveLevel(t) {
      const j = window.jarvisUI;
      if (this.ttsSource && this.ttsAnalyser && this.ttsFreqData) {
        this.ttsAnalyser.getByteFrequencyData(this.ttsFreqData);
        let sum = 0;
        for (let i = 0; i < this.ttsFreqData.length; i++) sum += this.ttsFreqData[i];
        return Math.min(1, (sum / this.ttsFreqData.length) / 170);
      }
      if (this.analyser && j && j.listening && this.freqData) {
        this.analyser.getByteFrequencyData(this.freqData);
        let sum = 0;
        for (let i = 0; i < this.freqData.length; i++) sum += this.freqData[i];
        return Math.min(1, (sum / this.freqData.length) / 220);
      }
      return 0;
    }

    startVisualizer(canvasId) {
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      let phase = 0;
      const draw = () => {
        phase += 0.085;
        const W = canvas.width = Math.max(240, canvas.clientWidth || 520);
        const H = canvas.height || 22;
        ctx.clearRect(0, 0, W, H);
        const bars = 56;
        const barW = Math.max(2, W / bars - 2);
        const j = window.jarvisUI;
        const listening = Boolean(j && j.listening);
        const realTts = Boolean(this.ttsSource && this.ttsAnalyser && this.ttsFreqData);
        const speaking = Boolean(j && j.isSpeaking);
        const pri = getComputedStyle(document.documentElement).getPropertyValue('--cyan').trim() || '#22d3ee';

        if (this.analyser && listening && this.freqData) {
          this.analyser.getByteFrequencyData(this.freqData);
        }
        if (realTts) {
          this.ttsAnalyser.getByteFrequencyData(this.ttsFreqData);
        }

        for (let i = 0; i < bars; i++) {
          let amp = 0.06;
          if (listening && this.freqData) {
            amp = Math.max(0.08, this.freqData[i % this.freqData.length] / 235);
          } else if (realTts) {
            amp = Math.max(0.1, this.ttsFreqData[i % this.ttsFreqData.length] / 210);
          }
          const h = Math.max(2, amp * (H - 4));
          ctx.fillStyle = listening ? '#f43f5e' : pri;
          ctx.globalAlpha = 0.35 + amp * 0.65;
          ctx.fillRect(i * (barW + 2), (H - h) / 2, barW, h);
        }
        ctx.globalAlpha = 1;
        requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw);
    }
  }

  window.SoundEngine = new StarkSoundEngine();
})();
