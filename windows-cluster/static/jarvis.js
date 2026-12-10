/**
 * static/jarvis.js
 * Real Talking Human-Like J.A.R.V.I.S. Client:
 * - Automatic Audio Unlock on first click or explicit Voice Activate button
 * - Natural English Voice Picker (Ryan / George / Aria / Ravi / Google Male)
 * - SSE Token-by-Token Streaming + Sentence-Chunked Speech Synthesis (<300ms response)
 * - Proactive Background Auto-Narrator (`narrateProactive`)
 */
(function () {
  class JarvisClient {
    constructor() {
      this.voiceEnabled = true;
      this.autoNarrate = false;
      this.audioUnlocked = false;
      this.liveTalkMode = false;
      this.wakeWordMode = false;
      this.listening = false;
      this.recognition = null;
      this.sessionId = 'default';
      this.onAfterAction = null;
      this.selectedVoice = null;
      this.speakQueue = [];
      this.isSpeaking = false;
      this.voiceStatus = { kokoro_online: false, faster_whisper_installed: false };
      this.mediaRecorder = null;
      this.mediaChunks = [];
      this._initSpeechRecognition();
      this._initVoices();
      this._probeVoiceBackend();
    }

    async _probeVoiceBackend() {
      try {
        const d = await (await fetch('/api/voice/status')).json();
        if (d.ok) {
          this.voiceStatus = d;
          const badge = this._el('voiceStackBadge');
          if (badge) {
            const ttsLbl = d.kokoro_online ? 'Kokoro ONNX' : 'Browser TTS';
            const sttLbl = d.faster_whisper_installed ? 'Whisper STT' : 'Chrome SR';
            badge.textContent = `${ttsLbl} · ${sttLbl}`;
          }
        }
      } catch (_) {}
    }

    stopSpeaking() {
      this.speakQueue = [];
      this.isSpeaking = false;
      if (this._speakWatchdog) {
        clearTimeout(this._speakWatchdog);
        this._speakWatchdog = null;
      }
      window.SoundEngine?.stopPlayback();
      try { window.speechSynthesis?.cancel(); } catch (_) {}
      if (!this.listening) this.setReactorState('idle');
    }

    _el(id) {
      return document.getElementById(id);
    }

    _initVoices() {
      if (!window.speechSynthesis) return;
      const pickBest = () => {
        const voices = window.speechSynthesis.getVoices() || [];
        if (!voices.length) return;
        const preferred = [
          'Microsoft Ryan',
          'Microsoft George',
          'Google UK English Male',
          'Microsoft Ravi',
          'Microsoft Prabhat',
          'Microsoft Aria',
          'Microsoft Guy',
        ];
        let chosen = null;
        for (const p of preferred) {
          chosen = voices.find((v) => v.name && v.name.includes(p));
          if (chosen) break;
        }
        if (!chosen) {
          chosen = voices.find((v) => /^en[-_](IN|GB|US)/i.test(v.lang)) || voices[0];
        }
        this.selectedVoice = chosen || null;

        const sel = this._el('jarvisVoiceSelect');
        if (sel && sel.options.length === 0) {
          voices
            .filter((v) => /^en/i.test(v.lang))
            .slice(0, 12)
            .forEach((v) => {
              const opt = document.createElement('option');
              opt.value = v.name;
              opt.textContent = v.name.replace('Microsoft ', '').replace(' Online (Natural)', '');
              if (chosen && v.name === chosen.name) opt.selected = true;
              sel.appendChild(opt);
            });
          sel.onchange = () => {
            const match = (window.speechSynthesis.getVoices() || []).find((v) => v.name === sel.value);
            if (match) this.selectedVoice = match;
          };
        }
      };
      pickBest();
      window.speechSynthesis.onvoiceschanged = pickBest;
    }

    _unlockSync() {
      // Must run synchronously inside a user gesture so AudioContext is not suspended by autoplay policy
      try { window.SoundEngine?._ensureCtx(); } catch (_) {}
      try {
        if (window.speechSynthesis) {
          window.speechSynthesis.resume();
        }
      } catch (_) {}
    }

    async unlockAudio(speakWelcome = true) {
      this._unlockSync();
      try { await window.SoundEngine?.unlock?.(); } catch (_) {}
      const wasUnlocked = this.audioUnlocked;
      this.audioUnlocked = true;
      const btn = this._el('voiceUnlockBtn');
      if (btn) {
        btn.textContent = 'VOICE LIVE · SPEAKING';
        btn.classList.add('btn-live-on');
      }
      if (speakWelcome) {
        await this.speakWelcome();
      } else if (!wasUnlocked) {
        try { window.SoundEngine?.playMicOn(); } catch (_) {}
      }
    }

    async speakWelcome() {
      try {
        const res = await fetch('/api/jarvis/welcome');
        const data = await res.json();
        if (data?.text) {
          this.appendBubble('assistant', data.text, { action: 'live_brief' });
          this.queueSpeech(data.text, true);
        }
      } catch (_) {}
    }

    setReactorState(state, detail) {
      const label = this._el('jarvisStateLabel');
      const map = {
        idle: 'CORE ONLINE · STANDBY',
        listening: 'LISTENING (SPEAK NOW)...',
        thinking: 'TRANSCRIBING & REASONING...',
        speaking: 'SPEAKING LIVE BRIEFING',
      };
      if (label) {
        label.textContent = detail || map[state] || map.idle;
      }
      if (window.plasmaCore) window.plasmaCore.setMode(state || 'idle');
    }

    _initSpeechRecognition() {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) return;
      const rec = new SR();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-IN';
      rec.onstart = () => {
        this.listening = true;
        this.setReactorState('listening');
        const btn = this._el('jarvisMicBtn');
        if (btn) btn.classList.add('active-mic');
      };
      rec.onend = () => {
        this.listening = false;
        const btn = this._el('jarvisMicBtn');
        if (btn) btn.classList.remove('active-mic');
        if ((this.liveTalkMode || this.wakeWordMode) && !this.isSpeaking) {
          setTimeout(() => {
            if (this.liveTalkMode || this.wakeWordMode) {
              try { rec.start(); } catch (_) {}
            }
          }, 350);
        } else if (!this.isSpeaking) {
          this.setReactorState('idle');
        }
      };
      rec.onerror = () => {
        this.listening = false;
        if (!this.isSpeaking) this.setReactorState('idle');
      };
      rec.onresult = (ev) => {
        const transcript = (ev.results?.[0]?.[0]?.transcript || '').trim();
        if (!transcript) return;
        if (this.wakeWordMode) {
          if (/\bjarvis\b/i.test(transcript)) {
            const cmd = transcript.replace(/hey\s*jarvis|jarvis/ig, '').trim() || 'Live Status';
            this.send(cmd);
          }
          return;
        }
        this.send(transcript);
      };
      this.recognition = rec;
    }

    _pickMimeType() {
      const cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', ''];
      for (const m of cands) {
        if (!m || (window.MediaRecorder && MediaRecorder.isTypeSupported(m))) return m;
      }
      return '';
    }

    _updateMicMeter(pct) {
      const fill = this._el('micLevelFill');
      if (fill) fill.style.width = `${Math.max(0, Math.min(100, Math.round(pct * 100)))}%`;
    }

    async toggleMic() {
      await this.unlockAudio(false);
      this.stopSpeaking();
      if (!this.voiceStatus?.faster_whisper_installed) {
        await this._probeVoiceBackend();
      }
      window.SoundEngine?.playMicOn();

      // Primary path: single shared MediaStream -> AnalyserNode VAD -> local faster-whisper STT
      if (this.voiceStatus?.faster_whisper_installed && navigator.mediaDevices?.getUserMedia) {
        if (this.listening && this.mediaRecorder && this.mediaRecorder.state === 'recording') {
          this.mediaRecorder.stop();
          return;
        }
        let stream = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
        } catch (err) {
          this.appendBubble('assistant', `Microphone blocked or unavailable (${err?.message || 'permission denied'}). Enable mic permission in Chrome address bar.`);
          this.setReactorState('idle', 'MIC PERMISSION NEEDED');
          return;
        }

        try {
          window.SoundEngine?.attachMicStream(stream);
          this.mediaChunks = [];
          const mime = this._pickMimeType();
          const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
          this.mediaRecorder = rec;
          this.listening = true;
          this.setReactorState('listening', 'LISTENING (AUTO-STOPS ON SILENCE)...');
          const micBtn = this._el('jarvisMicBtn');
          if (micBtn) { micBtn.classList.add('active-mic'); micBtn.textContent = 'Stop Mic'; }

          const startedAt = performance.now();
          let lastVoiceAt = startedAt;
          let heardVoice = false;
          const vadTimer = setInterval(() => {
            if (!this.listening || rec.state !== 'recording') { clearInterval(vadTimer); return; }
            const rms = window.SoundEngine?.getMicRms() || 0;
            this._updateMicMeter(rms);
            const now = performance.now();
            if (rms > 0.055) {
              heardVoice = true;
              lastVoiceAt = now;
            }
            if (heardVoice && (now - lastVoiceAt) > 1450 && (now - startedAt) > 1600) {
              rec.stop();
            } else if ((now - startedAt) > 15000) {
              rec.stop();
            }
          }, 120);

          rec.ondataavailable = (ev) => { if (ev.data?.size) this.mediaChunks.push(ev.data); };
          rec.onstop = async () => {
            clearInterval(vadTimer);
            this.listening = false;
            this._updateMicMeter(0);
            if (micBtn) { micBtn.classList.remove('active-mic'); micBtn.textContent = 'Mic'; }
            window.SoundEngine?.releaseMicStream();
            stream.getTracks().forEach((t) => t.stop());

            const blob = new Blob(this.mediaChunks, { type: mime || 'audio/webm' });
            if (blob.size < 2048) {
              this.setReactorState('idle', 'CLIP TOO SHORT — HOLD & SPEAK');
              this.appendBubble('assistant', 'Mic clip was under 2 KB (too short). Click Mic, speak clearly, then click Stop Mic or pause briefly.');
              return;
            }

            this.setReactorState('thinking', 'WHISPER TRANSCRIBING...');
            try {
              const stt = await (await fetch('/api/voice/stt', {
                method: 'POST',
                headers: { 'Content-Type': blob.type || 'audio/webm', 'X-Audio-Filename': 'mic.webm' },
                body: blob,
              })).json();
              if (stt.ok && stt.text && stt.text.trim()) {
                this.send(stt.text.trim());
                return;
              }
              this.appendBubble('assistant', stt.error || 'I could not catch clear English words in that audio clip. Please check your Windows default microphone and try again.');
            } catch (err) {
              this.appendBubble('assistant', `Voice transcription error: ${err?.message || 'network failure'}`);
            }
            this.setReactorState('idle');
            if (this.wakeWordMode && !this.isSpeaking) {
              setTimeout(() => { if (this.wakeWordMode && !this.listening) this.toggleMic(); }, 600);
            }
          };

          rec.start(250);
          return;
        } catch (err) {
          stream?.getTracks().forEach((t) => t.stop());
          window.SoundEngine?.releaseMicStream();
          this.appendBubble('assistant', `Mic recorder error: ${err?.message || 'unsupported codec'}`);
          this.setReactorState('idle');
          return;
        }
      }

      if (!this.recognition) {
        this.appendBubble('assistant', 'Microphone speech recognition is not supported in this browser; please type below.');
        return;
      }
      if (this.listening) {
        this.recognition.stop();
      } else {
        try { this.recognition.start(); } catch (_) {}
      }
    }

    toggleWakeWord() {
      this.unlockAudio(false);
      this.wakeWordMode = !this.wakeWordMode;
      const btn = this._el('wakeWordBtn');
      if (btn) {
        btn.textContent = this.wakeWordMode ? 'HANDS-FREE: ON' : 'HANDS-FREE: OFF';
        btn.classList.toggle('btn-live-on', this.wakeWordMode);
      }
      if (this.voiceStatus?.faster_whisper_installed && navigator.mediaDevices?.getUserMedia) {
        if (this.wakeWordMode && !this.listening) {
          this.toggleMic();
        } else if (!this.wakeWordMode && this.listening && this.mediaRecorder?.state === 'recording') {
          this.mediaRecorder.stop();
        }
        return;
      }
      if (this.wakeWordMode && this.recognition && !this.listening) {
        try { this.recognition.start(); } catch (_) {}
      } else if (!this.wakeWordMode && this.recognition && this.listening) {
        this.recognition.stop();
      }
    }

    executeHudDirectives(rawText) {
      const q = String(rawText || '').toLowerCase();
      if (/\[mode:globe\]|zone globe/.test(q)) window.HoloStage?.setMode('GLOBE');
      else if (/\[mode:cluster\]|cluster grid/.test(q)) window.HoloStage?.setMode('CLUSTER');
      else if (/\[mode:hololab\]|holo lab|zone chart|architecture blueprint/.test(q)) window.HoloStage?.setMode('HOLOLAB');
      else if (/\[mode:core\]|neural core/.test(q)) window.HoloStage?.setMode('CORE');
      if (/\[graph:zones\]|zone chart|zone density/.test(q)) window.HoloStage?.setGraph('zones');
      else if (/\[graph:tiers\]|tier wave/.test(q)) window.HoloStage?.setGraph('tiers');
      else if (/\[graph:velocity\]|velocity/.test(q)) window.HoloStage?.setGraph('velocity');
      else if (/\[graph:arch\]|architecture/.test(q)) window.HoloStage?.setGraph('arch');
      if (/mark-85 gold|gold theme|\[theme:gold\]/.test(q)) window.HoloStage?.setTheme('gold');
      else if (/stealth emerald|emerald theme|\[theme:emerald\]/.test(q)) window.HoloStage?.setTheme('emerald');
      else if (/arc cyan|cyan theme|\[theme:cyan\]/.test(q)) window.HoloStage?.setTheme('cyan');
    }

    toggleLiveTalk() {
      this.unlockAudio(false);
      this.liveTalkMode = !this.liveTalkMode;
      const btn = this._el('jarvisLiveBtn');
      if (btn) {
        btn.textContent = this.liveTalkMode ? 'Live Talk: ON' : 'Talk Live';
        btn.classList.toggle('btn-live-on', this.liveTalkMode);
      }
      if (this.liveTalkMode && this.recognition && !this.listening) {
        try { this.recognition.start(); } catch (_) {}
      } else if (!this.liveTalkMode && this.recognition && this.listening) {
        this.recognition.stop();
      }
    }

    toggleVoiceOut() {
      this.unlockAudio(false);
      this.voiceEnabled = !this.voiceEnabled;
      const btn = this._el('jarvisVoiceBtn');
      if (btn) btn.textContent = this.voiceEnabled ? 'Voice: ON' : 'Voice: OFF';
      if (!this.voiceEnabled && window.speechSynthesis) {
        this.speakQueue = [];
        this.isSpeaking = false;
        window.speechSynthesis.cancel();
        this.setReactorState('idle');
      }
    }

    toggleAutoNarrate() {
      this.autoNarrate = !this.autoNarrate;
      const btn = this._el('jarvisAutoBtn');
      if (btn) {
        btn.textContent = this.autoNarrate ? 'Auto-Narrate: ON' : 'Auto-Narrate: OFF';
        btn.classList.toggle('btn-live-on', this.autoNarrate);
      }
    }

    _sanitizeClientSpeech(text) {
      let s = String(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\[[A-Z_]+(?::[^\]]*)?\]/g, ' ');
      return s.replace(/[`*#_{}[\]]/g, ' ').replace(/\s+/g, ' ').trim();
    }

    queueSpeech(text, interrupt = false) {
      if (!this.voiceEnabled || !text) return;
      const clean = this._sanitizeClientSpeech(text);
      if (!clean) return;
      if (interrupt) {
        this.speakQueue = [];
        if (this._speakWatchdog) {
          clearTimeout(this._speakWatchdog);
          this._speakWatchdog = null;
        }
        window.SoundEngine?.stopPlayback();
        try { window.speechSynthesis?.cancel(); } catch (_) {}
        this.isSpeaking = false;
      }
      // Split long replies into <= 220 char chunks so both Kokoro and Chromium SpeechSynthesis stay responsive
      const sentences = clean.match(/[^.!?]+[.!?]*\s*/g) || [clean];
      let cur = '';
      for (const s of sentences) {
        const seg = s.trim();
        if (!seg) continue;
        if ((cur + ' ' + seg).trim().length <= 220) {
          cur = (cur ? cur + ' ' : '') + seg;
        } else {
          if (cur) this.speakQueue.push(cur);
          cur = seg.slice(0, 220);
        }
      }
      if (cur) this.speakQueue.push(cur);
      this._drainSpeakQueue();
    }

    async _drainSpeakQueue() {
      if (this.isSpeaking || this.speakQueue.length === 0) return;
      const chunk = this.speakQueue.shift();
      this.isSpeaking = true;
      this.setReactorState('speaking');

      let settled = false;
      const finishChunk = () => {
        if (settled) return;
        settled = true;
        if (this._speakWatchdog) {
          clearTimeout(this._speakWatchdog);
          this._speakWatchdog = null;
        }
        this.isSpeaking = false;
        if (this.speakQueue.length > 0) {
          this._drainSpeakQueue();
        } else {
          this.setReactorState('idle');
          if (this.wakeWordMode && !this.listening) {
            if (this.voiceStatus?.faster_whisper_installed && navigator.mediaDevices?.getUserMedia) {
              setTimeout(() => { if (this.wakeWordMode && !this.listening && !this.isSpeaking) this.toggleMic(); }, 350);
            } else if (this.recognition) {
              setTimeout(() => { try { this.recognition.start(); } catch (_) {} }, 260);
            }
          }
        }
      };

      // Safety watchdog so isSpeaking never locks up permanently
      this._speakWatchdog = setTimeout(finishChunk, 18000);

      // Try local Kokoro-82M CPU ONNX first via /api/voice/tts for realistic British voice + real AnalyserNode waves
      try {
        const res = await fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: chunk, voice: 'bm_george' }),
        });
        const ctype = res.headers.get('content-type') || '';
        if (res.ok && ctype.includes('audio')) {
          const buf = await res.arrayBuffer();
          const played = await window.SoundEngine?.playAudioBytes(buf, finishChunk);
          if (played) return;
        }
      } catch (_) {}

      // Fallback cleanly to OS SpeechSynthesis using sanitized text (never reading code/Markdown)
      if (!window.speechSynthesis) { finishChunk(); return; }
      try {
        window.speechSynthesis.resume();
        const speakWithVoice = (voiceObj, allowRetry) => {
          const utter = new SpeechSynthesisUtterance(chunk);
          if (voiceObj) utter.voice = voiceObj;
          utter.rate = 1.04;
          utter.pitch = 0.94;
          utter.onend = finishChunk;
          utter.onerror = () => {
            if (allowRetry) {
              const localFallback = (window.speechSynthesis.getVoices() || []).find((v) => v.localService && /^en/i.test(v.lang));
              if (localFallback && localFallback !== voiceObj) {
                speakWithVoice(localFallback, false);
                return;
              }
            }
            finishChunk();
          };
          window.speechSynthesis.speak(utter);
        };
        speakWithVoice(this.selectedVoice, true);
      } catch (_) {
        finishChunk();
      }
    }

    speak(text) {
      this.queueSpeech(text, true);
    }

    narrateProactive(text, force = false) {
      if ((!this.autoNarrate && !force) || !text) return;
      this.appendBubble('assistant', text, { action: 'auto_brief' });
      if (this.voiceEnabled) {
        this.queueSpeech(text, force);
      }
    }

    appendMsg(who, text, meta) {
      const role = String(who || '').toLowerCase() === 'user' || String(who || '').toLowerCase() === 'commander' ? 'user' : 'assistant';
      return this.appendBubble(role, text, meta);
    }

    appendBubble(role, text, meta) {
      const box = this._el('jarvisMessages');
      if (!box) return null;
      const div = document.createElement('div');
      div.className = 'j-msg ' + (role === 'user' ? 'j-user' : 'j-bot');

      const head = document.createElement('div');
      head.className = 'j-head';
      const who = role === 'user' ? 'COMMANDER' : 'J.A.R.V.I.S.';
      const tag = meta?.action && meta.action !== 'none' ? ` · ${meta.action.replace(/_/g, ' ').toUpperCase()}` : '';
      head.textContent = who + tag;

      const body = document.createElement('div');
      body.className = 'j-body';
      body.textContent = String(text || '');

      div.appendChild(head);
      div.appendChild(body);
      box.appendChild(div);
      box.scrollTop = box.scrollHeight;
      return { div, head, body };
    }

    async loadHistory() {
      try {
        const res = await fetch('/api/jarvis/history?session_id=' + encodeURIComponent(this.sessionId));
        const data = await res.json();
        const box = this._el('jarvisMessages');
        if (!box) return;
        box.innerHTML = '';
        const hist = Array.isArray(data.history) ? data.history : [];
        if (hist.length === 0) {
          const w = await fetch('/api/jarvis/welcome').then((r) => r.json()).catch(() => null);
          this.appendBubble(
            'assistant',
            w?.text || 'J.A.R.V.I.S. online on your cluster. Click Enable Voice above so I can brief you aloud in real time!'
          );
          return;
        }
        hist.forEach((m) => this.appendBubble(m.role, m.content, m.meta));
      } catch (_) {}
    }

    async send(customText) {
      this._unlockSync();
      await this.unlockAudio(false);
      const inp = this._el('jarvisInput');
      const msg = (customText !== undefined ? String(customText) : (inp ? inp.value : '')).trim();
      if (!msg) return;
      if (customText === undefined && inp) inp.value = '';

      this.appendBubble('user', msg);
      this.executeHudDirectives(msg);
      this.setReactorState('thinking');
      const liveBubble = this.appendBubble('assistant', '...', { action: 'streaming' });
      const box = this._el('jarvisMessages');

      try {
        const res = await fetch('/api/jarvis/chat-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: msg, session_id: this.sessionId }),
        });

        if (!res.ok || !res.body) {
          throw new Error('HTTP ' + res.status);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullText = '';
        let spokenCursor = 0;
        let firstInterrupt = true;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const raw of lines) {
            if (!raw.startsWith('data: ')) continue;
            try {
              const pkt = JSON.parse(raw.slice(6));
              if (pkt.type === 'meta' && pkt.action && pkt.action !== 'none' && liveBubble) {
                liveBubble.head.textContent = `J.A.R.V.I.S. · ${pkt.action.replace(/_/g, ' ').toUpperCase()}`;
              } else if (pkt.type === 'token') {
                fullText += pkt.text || '';
                if (liveBubble) {
                  liveBubble.body.textContent = fullText;
                  if (box) box.scrollTop = box.scrollHeight;
                }
                // Stream sentence chunks immediately to TTS so speech starts fast
                const pendingSpeech = fullText.slice(spokenCursor);
                const match = pendingSpeech.match(/^(.*?[.!?])(\s+|$)/);
                if (match && match[1].trim().length >= 8) {
                  this.queueSpeech(match[1], firstInterrupt);
                  firstInterrupt = false;
                  spokenCursor += match[0].length;
                }
              } else if (pkt.type === 'done') {
                if (pkt.hud_action) {
                  if (pkt.hud_action.mode) window.HoloStage?.setMode(pkt.hud_action.mode);
                  if (pkt.hud_action.graph) window.HoloStage?.setGraph(pkt.hud_action.graph);
                  if (pkt.hud_action.theme) window.HoloStage?.setTheme(pkt.hud_action.theme);
                }
                const leftover = fullText.slice(spokenCursor).trim();
                if (leftover) {
                  this.queueSpeech(leftover, firstInterrupt);
                  firstInterrupt = false;
                }
                if (liveBubble && pkt.model) {
                  const actLabel = pkt.action && pkt.action !== 'none' ? ` · ${pkt.action.toUpperCase()}` : '';
                  liveBubble.head.textContent = `J.A.R.V.I.S.${actLabel} (${pkt.model.replace('ollama:', '')})`;
                }
                if (!this.voiceEnabled || (!this.isSpeaking && this.speakQueue.length === 0)) {
                  this.setReactorState('idle');
                }
                if (typeof this.onAfterAction === 'function') {
                  this.onAfterAction(pkt);
                }
              }
            } catch (_) {}
          }
        }
      } catch (err) {
        if (liveBubble) liveBubble.body.textContent = 'Connection hiccup contacting cluster brain: ' + err.message;
        this.setReactorState('idle');
      }
    }

    quickAsk(prompt) {
      return this.send(prompt);
    }

    async clearChat() {
      try {
        await fetch('/api/jarvis/history?session_id=' + encodeURIComponent(this.sessionId), { method: 'DELETE' });
      } catch (_) {}
      const box = this._el('jarvisMessages');
      if (box) box.innerHTML = '';
      this.appendBubble('assistant', 'Memory wiped, sir. Fresh slate. What shall we conquer?');
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.jarvisUI = new JarvisClient();
    window.jarvisUI.loadHistory();
    // Wake AudioContext cleanly on any user gesture without triggering welcome TTS over UI clicks
    const unlockGesture = () => {
      if (window.jarvisUI) {
        window.jarvisUI._unlockSync();
        if (!window.jarvisUI.audioUnlocked || window.SoundEngine?.ctx?.state === 'suspended') {
          window.jarvisUI.unlockAudio(false);
        }
      }
    };
    window.addEventListener('pointerdown', unlockGesture);
    window.addEventListener('keydown', unlockGesture);
  });
})();
