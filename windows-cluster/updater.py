"""
windows-cluster/updater.py
Instant Signed Over-the-Air (OTA) P2P Auto-Updater.
Packages tracked application files inside windows-cluster/ into a deterministic tar.gz
with HMAC-SHA256 verification so all connected PCs & Laptops update cleanly in <4s.
"""

from __future__ import annotations

import base64
import gzip
import hashlib
import hmac
import io
import tarfile
from pathlib import Path
from typing import Dict, Tuple


INCLUDE_EXTENSIONS = {".py", ".js", ".html", ".bat", ".ps1", ".sh", ".txt", ".md", ".example"}
EXCLUDE_DIRS = {"__pycache__", "data", "vector_store", "training_data", "archive_vault", "dist", ".git", ".ml_venv", "models_voice", "node_modules", "logs"}
SAFE_DATA_FILES = {"data/india_pincodes_full.csv.gz"}


def _deterministic_tar_filter(ti: tarfile.TarInfo) -> tarfile.TarInfo:
    ti.mtime = 0
    ti.uid = 0
    ti.gid = 0
    ti.uname = ""
    ti.gname = ""
    ti.mode = 0o644 if ti.isfile() else 0o755
    return ti


def build_signed_bundle(app_dir: Path, api_key: str) -> Tuple[bytes, str, str]:
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode="w") as tf:
            for path in sorted(app_dir.rglob("*"), key=lambda p: p.relative_to(app_dir).as_posix()):
                if path.is_dir():
                    continue
                rel = path.relative_to(app_dir)
                rel_pos = rel.as_posix()
                if rel_pos not in SAFE_DATA_FILES:
                    if any(part in EXCLUDE_DIRS for part in rel.parts):
                        continue
                    if rel.name == ".env" or path.suffix.lower() not in INCLUDE_EXTENSIONS:
                        continue
                tf.add(path, arcname=rel_pos, filter=_deterministic_tar_filter)
    blob = buf.getvalue()
    bundle_sha = hashlib.sha256(blob).hexdigest()
    sig = hmac.new(api_key.encode("utf-8"), blob, hashlib.sha256).hexdigest()
    return blob, bundle_sha[:12], sig


def verify_and_apply_bundle(blob: bytes, sig: str, api_key: str, target_dir: Path) -> Dict[str, object]:
    expected = hmac.new(api_key.encode("utf-8"), blob, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(str(sig or ""), expected):
        raise ValueError("OTA bundle HMAC signature mismatch — rejected.")

    updated_files = 0
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as tf:
        for member in tf.getmembers():
            if not member.isfile():
                continue
            clean_name = Path(member.name)
            if clean_name.is_absolute() or ".." in clean_name.parts:
                continue
            dest = target_dir / clean_name
            dest.parent.mkdir(parents=True, exist_ok=True)
            fobj = tf.extractfile(member)
            if fobj is None:
                continue
            data = fobj.read()
            tmp = dest.with_suffix(dest.suffix + ".ota_tmp")
            tmp.write_bytes(data)
            tmp.replace(dest)
            updated_files += 1

    return {
        "ok": True,
        "updated_files": updated_files,
        "version": hashlib.sha256(blob).hexdigest()[:12],
    }
