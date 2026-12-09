"""
windows-cluster/voice_engine.py
Local Natural Voice Stack (Zero VRAM Contention on Main PC GPU):
  1) Speech Sanitizer: strips fenced code blocks, raw JSON, URLs, & Markdown symbols
     so code/tables display visually on the HUD while J.A.R.V.I.S. speaks crisp natural English.
  2) Kokoro-82M TTS Client (CPU ONNX :8880 `bm_george` or kokoro-onnx) with graceful fallback.
  3) `faster-whisper` Indian-English + Dev-Vocab STT (`language="en"`, `vad_filter=True`, `DOMAIN_PROMPT`).
"""

from __future__ import annotations

import io
import os
import re
import tempfile
from pathlib import Path
from typing import Any, Dict, Optional

import httpx


KOKORO_URL = os.getenv("KOKORO_URL", "http://127.0.0.1:8880").rstrip("/")
MODELS_VOICE_DIR = Path(os.getenv("MODELS_VOICE_DIR") or (Path(__file__).resolve().parent / "models_voice"))
KOKORO_ONNX_PATH = MODELS_VOICE_DIR / "kokoro-v1.0.onnx"
KOKORO_VOICES_PATH = MODELS_VOICE_DIR / "voices-v1.0.bin"
WHISPER_PEER_URL = os.getenv("WHISPER_PEER_URL", "").rstrip("/")
WHISPER_MODEL_SIZE = os.getenv("WHISPER_MODEL_SIZE", "small")
MIN_STT_BYTES = 2048

DOMAIN_PROMPT = (
    "Jarvis, Qwen, Ollama, FastAPI, SQLite WAL, GGUF, QLoRA, Gosom, Justdial, "
    "IndiaMART, Sulekha, ScraperAI, Guntur, Chilakaluripet, Arundelpet, Brodipet, "
    "Kodad, Tenali, Mangalagiri, Vijayawada, Hyderabad, Telangana, Andhra Pradesh, "
    "Kalyana Mandapam, pincode, deduplication, enrichment, webhook."
)

_WHISPER_SINGLETON = None
_KOKORO_SINGLETON = None


def sanitize_for_speech(text: str) -> str:
    """
    Converts Markdown + code + JSON LLM replies into clean, natural spoken English.
    Removes fenced code blocks, JSON payloads, URLs, and formatting symbols.
    """
    s = str(text or "").strip()
    if not s:
        return ""
    had_code = bool(re.search(r"```[\s\S]*?```", s))
    s = re.sub(r"<tool_call>[\s\S]*?</tool_call>", " ", s)
    s = re.sub(r"<tools>[\s\S]*?</tools>", " ", s)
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


def _kokoro_native_ready() -> bool:
    try:
        import importlib.util
        return (
            importlib.util.find_spec("kokoro_onnx") is not None
            and importlib.util.find_spec("soundfile") is not None
            and KOKORO_ONNX_PATH.exists()
            and KOKORO_VOICES_PATH.exists()
        )
    except Exception:
        return False


def _get_kokoro_engine():
    global _KOKORO_SINGLETON
    if _KOKORO_SINGLETON is None:
        from kokoro_onnx import Kokoro
        _KOKORO_SINGLETON = Kokoro(str(KOKORO_ONNX_PATH), str(KOKORO_VOICES_PATH))
    return _KOKORO_SINGLETON


def _synthesize_kokoro_onnx_sync(spoken: str, voice: str = "bm_george") -> bytes:
    import soundfile as sf
    kokoro = _get_kokoro_engine()
    lang = "en-gb" if str(voice or "bm_george").startswith(("bm_", "bf_")) else "en-us"
    samples, sample_rate = kokoro.create(spoken, voice=voice or "bm_george", speed=1.04, lang=lang)
    buf = io.BytesIO()
    sf.write(buf, samples, sample_rate, format="WAV")
    return buf.getvalue()


async def check_voice_stack_status() -> Dict[str, Any]:
    kokoro_native = _kokoro_native_ready()
    kokoro_http_up = False
    if not kokoro_native:
        try:
            async with httpx.AsyncClient(timeout=1.5) as client:
                r = await client.get(f"{KOKORO_URL}/health")
                kokoro_http_up = r.status_code < 400
        except Exception:
            kokoro_http_up = False

    whisper_ready = False
    try:
        import importlib.util
        whisper_ready = importlib.util.find_spec("faster_whisper") is not None
    except Exception:
        whisper_ready = False

    return {
        "kokoro_mode": "native_python_onnx" if kokoro_native else ("http_sidecar" if kokoro_http_up else "browser_fallback"),
        "kokoro_native_ready": kokoro_native,
        "kokoro_url": KOKORO_URL,
        "kokoro_online": bool(kokoro_native or kokoro_http_up),
        "whisper_peer_url": WHISPER_PEER_URL,
        "faster_whisper_installed": whisper_ready,
        "min_stt_bytes": MIN_STT_BYTES,
        "default_voice": "bm_george",
        "stt_lang": "en-IN",
    }


async def synthesize_tts_audio(text: str, voice: str = "bm_george") -> Dict[str, Any]:
    """
    Synthesizes natural British English speech locally via native Python `kokoro-onnx`
    (CPU ONNX, ~300-400 MB RAM, 0 VRAM, zero Docker/WSL overhead), with graceful fallback.
    """
    spoken = sanitize_for_speech(text)
    if not spoken:
        return {"ok": False, "fallback": "empty", "spoken_text": ""}

    if _kokoro_native_ready():
        try:
            wav_bytes = await __import__("asyncio").to_thread(_synthesize_kokoro_onnx_sync, spoken, voice or "bm_george")
            if wav_bytes:
                return {
                    "ok": True,
                    "engine": "kokoro_python_onnx",
                    "media_type": "audio/wav",
                    "audio_bytes": wav_bytes,
                    "spoken_text": spoken,
                }
        except Exception:
            pass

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
                    "engine": "kokoro_cpu_onnx_http",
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
        "hint": "Install kokoro-onnx + models_voice files via setup_voice_stack.ps1",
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
    or CPU `faster-whisper` (`small` `int8`), rejecting tiny (< 2 KB) clips before decoding.
    """
    if not audio_bytes or len(audio_bytes) < MIN_STT_BYTES:
        return {
            "ok": False,
            "skipped": True,
            "fallback": "browser_en_in",
            "error": f"Audio clip shorter than 2 KB guard ({len(audio_bytes or b'')} bytes); ignored to prevent decoder error.",
        }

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
        err_str = str(exc or "")
        low_err = err_str.lower()
        if "invalid data" in low_err or "1094995529" in low_err or "ebml" in low_err or "moov" in low_err:
            return {
                "ok": False,
                "skipped": True,
                "fallback": "browser_en_in",
                "error": "Mic clip could not be parsed (fragmented WebM stream); switching to clean WAV capture.",
            }
        return {"ok": False, "fallback": "browser_en_in", "error": f"Voice transcription note: {err_str[:120]}"}

    return {
        "ok": False,
        "fallback": "browser_en_in",
        "hint": "Using browser en-IN speech fallback until faster-whisper is installed via setup_voice_stack.ps1",
    }
