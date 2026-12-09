"""
windows-cluster/sidecar_supervisor.py
Auto-starts and supervises ../server/python/tls_engine.py (:5003) on Windows PCs/Laptops
so Cloudflare bypass, gmapDirect, YellowPages, JustDial, and IndiaMART work seamlessly
without changing any files in ../server/.
"""

from __future__ import annotations

import asyncio
import os
import subprocess
import sys
from pathlib import Path
from typing import Optional

import httpx


REPO_ROOT = Path(__file__).resolve().parent.parent
TLS_SCRIPT = REPO_ROOT / "server" / "python" / "tls_engine.py"
DEFAULT_PORT = int(os.getenv("TLS_SIDECAR_PORT", "5003"))


class TlsSidecarSupervisor:
    def __init__(self, port: int = DEFAULT_PORT, enabled: bool = True):
        self.port = int(port)
        self.enabled = bool(enabled and TLS_SCRIPT.exists())
        self.proc: Optional[subprocess.Popen] = None
        self.healthy: bool = False
        self.restarts: int = 0
        self.last_error: str = ""

    async def check_health(self) -> bool:
        if not self.enabled:
            self.healthy = False
            return False
        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                r = await client.get(f"http://127.0.0.1:{self.port}/health")
                self.healthy = r.status_code == 200
                if self.healthy:
                    self.last_error = ""
                return self.healthy
        except Exception:
            self.healthy = False
            return False

    def ensure_started(self) -> None:
        if not self.enabled:
            return
        if self.proc is not None and self.proc.poll() is None:
            return
        env = os.environ.copy()
        env["TLS_BATCH_WORKERS"] = env.get("TLS_BATCH_WORKERS", "16")
        env["PYTHONUNBUFFERED"] = "1"
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            self.proc = subprocess.Popen(
                [sys.executable, str(TLS_SCRIPT), str(self.port)],
                cwd=str(REPO_ROOT),
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=creation_flags,
            )
            self.restarts += 1
        except Exception as exc:
            self.last_error = str(exc)[:200]
            self.healthy = False

    async def supervise_loop(self, stop_event: asyncio.Event) -> None:
        if not self.enabled:
            return
        while not stop_event.is_set():
            ok = await self.check_health()
            if not ok:
                self.ensure_started()
                await asyncio.sleep(2.5)
                await self.check_health()
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=12.0)
            except asyncio.TimeoutError:
                pass

    def stop(self) -> None:
        if self.proc is not None and self.proc.poll() is None:
            try:
                self.proc.terminate()
                self.proc.wait(timeout=3.0)
            except Exception:
                try:
                    self.proc.kill()
                except Exception:
                    pass
        self.healthy = False
