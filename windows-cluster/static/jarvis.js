/**
 * static/jarvis.js
 * J.A.R.V.I.S. Real-Time Hands-Free Two-Way Voice & Long-Context Chat Controller.
 * Supports Push-to-Talk ("MIC VOICE") + Continuous Conversation Loop ("LIVE TALK").
 */
(function () {
  class JarvisClient {
    constructor({ threadEl, inputEl, micBtnEl, liveBtnEl, voiceToggleEl }) {
      this.threadEl = threadEl;
      this.inputEl = inputEl;
      this.micBtnEl = micBtnEl;
      this.liveBtnEl = liveBtnEl;
      this.voiceToggleEl = voiceToggleEl;
      this.voiceEnabled = true;
      this.continuous = false;
      this.listening = false;
      this.sessionId = 'main_command';
      this.recog = null;
      this._initSpeech();
      this.loadHistory();
    }

    _initSpeech() {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR || !this.micBtnEl) {
        if (this.micBtnEl) this.micBtnEl.title = 'Voice mic requires Chrome or Edge';
        return;
      }
      this.recog = new SR();
      this.recog.lang = 'en-IN';
      this.recog.interimResults = false;
      this.recog.maxAlternatives = 1;
      this.recog.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          this.inputEl.value = transcript;
          this.send();
        }
      };
      this.recog.onend = () => {
        this.listening = false;
        this._syncMicUi();
      };
      this.recog.onerror = () => {
        this.listening = false;
        this._syncMicUi();
      };
    }

    _syncMicUi() {
      if (this.micBtnEl) {
        this.micBtnEl.textContent = this.listening ? 'LISTENING...' : 'MIC VOICE';
        this.micBtnEl.className = this.listening ? 'active' : '';
      }
      if (this.liveBtnEl) {
        this.liveBtnEl.textContent = this.continuous ? 'LIVE TALK: ON' : 'LIVE TALK';
        this.liveBtnEl.className = this.continuous ? 'active' : '';
      }
    }

    startMic() {
      if (!this.recog || this.listening) return;
      try {
        this.listening = true;
        this.recog.start();
        this._syncMicUi();
      } catch (_) {
        this.listening = false;
      }
    }

    toggleMic() {
      if (!this.recog) {
        this.appendBubble('assistant', 'Voice microphone is unavailable in this browser; type your question below.');
        return;
      }
      if (this.listening) {
        this.continuous = false;
        this.recog.stop();
        this.listening = false;
        this._syncMicUi();
      } else {
        this.startMic();
      }
    }

    toggleLiveTalk() {
      if (!this.recog) {
        this.appendBubble('assistant', 'Live continuous voice requires Chrome or Edge.');
        return;
      }
      this.continuous = !this.continuous;
      this.voiceEnabled = true;
      this._syncMicUi();
      if (this.continuous) {
        this.appendBubble('assistant', 'Continuous voice conversation enabled. Speak now, Sir.');
        this.speak('Continuous voice conversation enabled. I am listening.', () => this.startMic());
      } else if (this.listening) {
        this.recog.stop();
      }
    }

    toggleVoiceOut() {
      this.voiceEnabled = !this.voiceEnabled;
      if (this.voiceToggleEl) {
        this.voiceToggleEl.textContent = this.voiceEnabled ? 'VOICE ON' : 'VOICE MUTE';
        this.voiceToggleEl.className = this.voiceEnabled ? 'active' : '';
      }
      if (!this.voiceEnabled && window.speechSynthesis) window.speechSynthesis.cancel();
    }

    speak(text, onDone = null) {
      if (!this.voiceEnabled || !window.speechSynthesis || !text) {
        if (onDone) onDone();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(String(text).slice(0, 360));
        utt.rate = 1.04;
        utt.pitch = 0.94;
        utt.onend = () => {
          if (onDone) onDone();
          else if (this.continuous) setTimeout(() => this.startMic(), 250);
        };
        window.speechSynthesis.speak(utt);
      } catch (_) {
        if (onDone) onDone();
      }
    }

    appendBubble(role, text) {
      const div = document.createElement('div');
      div.style.cssText = role === 'user'
        ? 'align-self:flex-end; background:#0f2942; border:1px solid #1e4b75; padding:6px 9px; border-radius:9px; font-size:11px; max-width:92%; color:#e0f2fe;'
        : 'align-self:flex-start; background:#061621; border:1px solid #10b98144; padding:6px 9px; border-radius:9px; font-size:11px; max-width:96%; color:#d1fae5; line-height:1.45;';
      div.textContent = role === 'user' ? `YOU: ${text}` : `J.A.R.V.I.S.: ${text}`;
      this.threadEl.appendChild(div);
      while (this.threadEl.children.length > 36) this.threadEl.removeChild(this.threadEl.firstChild);
      this.threadEl.scrollTop = this.threadEl.scrollHeight;
    }

    async loadHistory() {
      try {
        const d = await (await fetch(`/api/jarvis/history?session_id=${encodeURIComponent(this.sessionId)}`)).json();
        this.threadEl.innerHTML = '';
        for (const m of d.history || []) this.appendBubble(m.role, m.content);
        if (!(d.history || []).length) {
          this.appendBubble('assistant', 'Pre-training ready, Sir. Click LIVE TALK to speak hands-free about villages, mandals, states, categories, or cluster status.');
        }
      } catch (_) {}
    }

    async send() {
      const msg = (this.inputEl.value || '').trim();
      if (!msg) return;
      this.inputEl.value = '';
      this.appendBubble('user', msg);
      try {
        const res = await fetch('/api/jarvis/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: msg, session_id: this.sessionId })
        });
        const d = await res.json();
        const reply = d.reply || 'Command processed.';
        this.appendBubble('assistant', reply);
        this.speak(reply);
      } catch (_) {
        this.appendBubble('assistant', 'Local J.A.R.V.I.S. core busy — retrying cleanly.');
      }
    }
  }

  window.initJarvisClient = (opts) => new JarvisClient(opts);
})();
