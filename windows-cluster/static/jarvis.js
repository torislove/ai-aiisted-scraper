/**
 * static/jarvis.js
 * Holographic J.A.R.V.I.S. Animated Voice & Decision Client:
 * - Animated Arc-Reactor state machine (idle / listening / thinking / speaking)
 * - Continuous Web Speech API Dictation + Neural TTS Voice Output
 * - Persistent SQLite conversation log via /api/jarvis/chat & /api/jarvis/history
 */
(function () {
  class JarvisClient {
    constructor() {
      this.voiceEnabled = true;
      this.liveTalkMode = false;
      this.listening = false;
      this.recognition = null;
      this.sessionId = 'default';
      this.onAfterAction = null;
      this._initSpeech();
    }

    _el(id) {
      return document.getElementById(id);
    }

    setReactorState(state) {
      const reactor = this._el('jarvisReactor');
      const label = this._el('jarvisStateLabel');
      const map = {
        idle: 'CORE ONLINE · STANDBY',
        listening: 'VOICE RECEPTOR ACTIVE',
        thinking: 'REASONING OVER VECTOR BRAIN...',
        speaking: 'TRANSMITTING VOICE BRIEF',
      };
      if (reactor) {
        reactor.classList.remove('state-idle', 'state-listening', 'state-thinking', 'state-speaking');
        reactor.classList.add('state-' + (state || 'idle'));
      }
      if (label) {
        label.textContent = map[state] || map.idle;
      }
    }

    _initSpeech() {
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
        if (this.liveTalkMode && !window.speechSynthesis?.speaking) {
          setTimeout(() => {
            if (this.liveTalkMode) {
              try { rec.start(); } catch (_) {}
            }
          }, 350);
        } else {
          this.setReactorState('idle');
        }
      };
      rec.onerror = () => {
        this.listening = false;
        this.setReactorState('idle');
      };
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (transcript.trim()) {
          this.send(transcript.trim());
        }
      };
      this.recognition = rec;
    }

    toggleMic() {
      if (!this.recognition) {
        this.appendBubble('assistant', 'Microphone speech recognition is not supported in this browser; please type below.');
        return;
      }
      if (this.listening) {
        this.recognition.stop();
      } else {
        try {
          this.recognition.start();
        } catch (_) {}
      }
    }

    toggleLiveTalk() {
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
      this.voiceEnabled = !this.voiceEnabled;
      const btn = this._el('jarvisVoiceBtn');
      if (btn) btn.textContent = this.voiceEnabled ? 'Voice: ON' : 'Voice: OFF';
      if (!this.voiceEnabled && window.speechSynthesis) {
        window.speechSynthesis.cancel();
        this.setReactorState('idle');
      }
    }

    speak(text) {
      if (!this.voiceEnabled || !window.speechSynthesis || !text) return;
      try {
        window.speechSynthesis.cancel();
        const clean = String(text).replace(/[`*#_{}[\]]/g, ' ').slice(0, 460);
        const utter = new SpeechSynthesisUtterance(clean);
        utter.rate = 1.04;
        utter.pitch = 0.96;
        utter.onstart = () => this.setReactorState('speaking');
        utter.onend = () => {
          this.setReactorState('idle');
          if (this.liveTalkMode && this.recognition && !this.listening) {
            setTimeout(() => {
              try { this.recognition.start(); } catch (_) {}
            }, 250);
          }
        };
        window.speechSynthesis.speak(utter);
      } catch (_) {}
    }

    appendBubble(role, text, meta) {
      const box = this._el('jarvisMessages');
      if (!box) return;
      const div = document.createElement('div');
      div.className = 'j-msg ' + (role === 'user' ? 'j-user' : 'j-bot');

      const head = document.createElement('div');
      head.className = 'j-head';
      const who = role === 'user' ? 'COMMANDER' : 'J.A.R.V.I.S.';
      const tag = meta?.action && meta.action !== 'none' ? ` · ACTION: ${meta.action}` : '';
      head.textContent = who + tag;

      const body = document.createElement('div');
      body.className = 'j-body';
      body.textContent = String(text || '');

      div.appendChild(head);
      div.appendChild(body);
      box.appendChild(div);
      box.scrollTop = box.scrollHeight;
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
          this.appendBubble(
            'assistant',
            'J.A.R.V.I.S. online. All 3-tier business umbrellas (including Software & Technology), live 5-epoch trainer, and India-first P2P nodes are standing by. Ask me anything or say "Run live 5-epoch training".'
          );
          return;
        }
        hist.forEach((m) => this.appendBubble(m.role, m.content, m.meta));
      } catch (_) {}
    }

    async send(customText) {
      const inp = this._el('jarvisInput');
      const msg = (customText !== undefined ? String(customText) : (inp ? inp.value : '')).trim();
      if (!msg) return;
      if (customText === undefined && inp) inp.value = '';

      this.appendBubble('user', msg);
      this.setReactorState('thinking');

      try {
        const res = await fetch('/api/jarvis/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: msg, session_id: this.sessionId }),
        });
        const data = await res.json();
        const reply = data.reply || 'Command executed.';
        this.appendBubble('assistant', reply, { action: data.action });
        this.speak(reply);
        if (!this.voiceEnabled || !window.speechSynthesis) {
          this.setReactorState('idle');
        }
        if (typeof this.onAfterAction === 'function') {
          this.onAfterAction(data);
        }
      } catch (err) {
        this.appendBubble('assistant', 'Connection hiccup contacting cluster brain: ' + err.message);
        this.setReactorState('idle');
      }
    }

    quickAsk(prompt) {
      return this.send(prompt);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.jarvisUI = new JarvisClient();
    window.jarvisUI.loadHistory();
  });
})();
