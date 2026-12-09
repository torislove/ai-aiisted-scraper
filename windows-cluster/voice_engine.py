"""
windows-cluster/voice_engine.py
Local Natural Voice Stack (Zero VRAM Contention on Main PC GPU):
  1) Speech Sanitizer: strips fenced code blocks, raw JSON, URLs, & Markdown symbols
     so code/tables display visually on the HUD while J.A.R.V.I.S. speaks crisp natural English.
  2) Kokoro-82M TTS Client (CPU ONNX :8880 `bm_george` or kokoro-onnx) with graceful fallback.
  3) `faster-whisper` Indian-English + Dev-Vocab STT (`language="en"`, `vad_filter=True`, `DOMAIN_PROMPT`).
"""

from __future__ import annotations

import os
import re
import tempfile
from pathlib import Path
from typing import Any, Dict, Optional

import httpx


KOKORO_URL = os.getenv("KOKORO_URL", "http://127.0.0.1:8880").rstrip("/")
WHISPER_PEER_URL = os.getenv("WHISPER_PEER_URL", "").rstrip("/")
WHISPER_MODEL_SIZE = os.getenv("WHISPER_MODEL_SIZE", "small")

DOMAIN_PROMPT = (
    "Jarvis, Qwen, Ollama, FastAPI, SQLite WAL, GGUF, QLoRA, Gosom, Justdial, "
    "IndiaMART, Sulekha, ScraperAI, Guntur, Chilakaluripet, Arundelpet, Brodipet, "
    "Kodad, Tenali, Mangalagiri, Vijayawada, Hyderabad, Telangana, Andhra Pradesh, "
    "Kalyana Mandapam, pincode, deduplication, enrichment, webhook."
)

_WHISPER_SINGLETON = None


def sanitize_for_speech(text: str) -> str:
    """
    Converts Markdown + code + JSON LLM replies into clean, natural spoken English.
    Removes fenced code blocks, JSON payloads, URLs, and formatting symbols.
    """
    s = str(text or "").strip()
    if not s:
        return ""
    had_code = bool(re.search(r"```[\s\S]*?```", s))
    s = re.sub(r"```[\s\S]*?```", " ", s)
    s = re.sub(r"\{[^{}]{20,}\}", " ", s)
    s = re.sub(r"https?://\S+", " ", s)
    s = re.sub(r"\[([A-Z_]+)(?::[^\]]*)?\]", " ", s)
    s = re.sub(r"[`*_#>|~]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if not s and had_code:
        return "I have displayed the code and structured details on your screen, sir."
    if had_code and len(s) < 280 and "screen" not in s.lower():
        s = f"{s.rstrip('.')} — full details are displayed on your HUD."
    return s[:650]


async def check_voice_stack_status() -> Dict[str, Any]:
    kokoro_up = False
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            r = await client.get(f"{KOKORO_URL}/health")
            kokoro_up = r.status_code < 400
    except Exception:
        kokoro_up = False

    whisper_ready = False
    try:
        import importlib.util
        whisper_ready = importlib.util.find_spec("faster_whisper") is not None
    except Exception:
        whisper_ready = False

    return {
        "kokoro_url": KOKORO_URL,
        "kokoro_online": kokoro_up,
        "whisper_peer_url": WHISPER_PEER_URL,
        "faster_whisper_installed": whisper_ready,
        "default_voice": "bm_george",
        "stt_lang": "en-IN",
    }


async def synthesize_tts_audio(text: str, voice: str = "bm_george") -> Dict[str, Any]:
    """
    Calls local Kokoro-82M CPU server (:8880) to synthesize natural British English speech
    while consuming 0 VRAM. Falls back cleanly with sanitized `spoken_text` if offline.
    """
    spoken = sanitize_for_speech(text)
    if not spoken:
        return {"ok": False, "fallback": "empty", "spoken_text": ""}

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            r = await client.post(
                f"{KOKORO_URL}/v1/audio/speech",
                json={
                    "model": "kokoro",
                    "input": spoken,
                    "voice": voice or "bm_george",
                    "response_format": "mp3",
                    "speed": 1.04,
                },
            )
            if r.status_code == 200 and r.content:
                return {
                    "ok": True,
                    "engine": "kokoro_cpu_onnx",
                    "media_type": "audio/mpeg",
                    "audio_bytes": r.content,
                    "spoken_text": spoken,
                }
    except Exception:
        pass

    return {
        "ok": False,
        "fallback": "browser_tts",
        "spoken_text": spoken,
        "hint": "Start Kokoro TTS container on :8880 via setup_voice_stack.ps1",
    }


def _get_whisper_model():
    global _WHISPER_SINGLETON
    if _WHISPER_SINGLETON is None:
        from faster_whisper import WhisperModel
        _WHISPER_SINGLETON = WhisperModel(WHISPER_MODEL_SIZE, device="cpu", compute_type="int8")
    return _WHISPER_SINGLETON


def _transcribe_local_sync(audio_bytes: bytes, suffix: str = ".webm") -> str:
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tf:
            tf.write(audio_bytes)
            tmp_path = tf.name
        model = _get_whisper_model()
        segments, _ = model.transcribe(
            tmp_path,
            language="en",
            vad_filter=True,
            beam_size=5,
            initial_prompt=DOMAIN_PROMPT,
        )
        return " ".join(s.text.strip() for s in segments if s.text).strip()
    finally:
        if tmp_path:
            try:
                Path(tmp_path).unlink(missing_ok=True)
            except Exception:
                pass


async def transcribe_stt_audio(audio_bytes: bytes, filename: str = "mic.webm") -> Dict[str, Any]:
    """
    Transcribes Indian-accented English + technical vocabulary locally via LAN Whisper Peer
    or CPU `faster-whisper` (`small` `int8`), returning clean transcript or fallback signal.
    """
    if not audio_bytes:
        return {"ok": False, "error": "Empty audio payload"}

    if WHISPER_PEER_URL:
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.post(
                    f"{WHISPER_PEER_URL}/v1/audio/transcriptions",
                    files={"file": (filename, audio_bytes, "audio/webm")},
                    data={"language": "en", "prompt": DOMAIN_PROMPT},
                )
                if r.status_code == 200:
                    txt = str((r.json() or {}).get("text") or "").strip()
                    if txt:
                        return {"ok": True, "engine": "lan_whisper_peer", "text": txt}
        except Exception:
            pass

    try:
        import importlib.util
        if importlib.util.find_spec("faster_whisper") is not None:
            suf = Path(filename).suffix or ".webm"
            txt = await __import__("asyncio").to_thread(_transcribe_local_sync, audio_bytes, suf)
            return {"ok": True, "engine": f"faster_whisper_{WHISPER_MODEL_SIZE}", "text": txt}
    except Exception as exc:
        return {"ok": False, "fallback": "browser_en_in", "error": str(exc)}

    return {
        "ok": False,
        "fallback": "browser_en_in",
        "hint": "Using browser en-IN speech fallback until faster-whisper is installed via setup_voice_stack.ps1",
    }
