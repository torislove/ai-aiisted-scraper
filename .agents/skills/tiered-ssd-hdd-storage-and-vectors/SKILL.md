---
name: tiered-ssd-hdd-storage-and-vectors
description: Tiered storage separation between high-IOPS NVMe SSDs (SQLite WAL, Vector Indexes, active LoRA checkpoints) and multi-terabyte HDDs (cold partitioned Country/State/District archives and JSONL training lakes).
---

# Tiered SSD + 2 TB HDD Storage & Vector Training Architecture

## 1. Hardware Storage Tiers
- **Tier 1 — Hot NVMe / Fast SSD (`HOT_STORAGE_DIR`):**
  - Hosts live SQLite WAL files (`cluster_node_*.db`, `.db-wal`, `.db-shm`) with `PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;`.
  - Hosts active cosine/float32 Vector Indexes (`vector_store/vectors.npy` + `meta.jsonl`) for sub-millisecond JARVIS RAG queries.
  - Hosts active CUDA 4-bit LoRA adapters (`training_data/lora_adapter/`) on the RTX 3050 machine.
- **Tier 2 — Warm / Cold Archive Drive (`ARCHIVE_HDD_DIR`, auto-selected 2 TB HDD when attached):**
  - Automatically detects secondary/external physical drives (`MediaType == HDD` or secondary `>= 500 GB` drives via Windows CIM/WMI) and falls back cleanly to SSD archive when single-drive.
  - Every `15 minutes` (or `2,000` new verified leads), `storage_tier.py` exports deduplicated incremental batches cleanly without locking hot queries into:
    - Partitioned SQLite Vault shards: `<ARCHIVE>/vault/<COUNTRY>/<STATE>/leads_vault.db` (plus `.parquet` if `pyarrow` installed!)
    - Cleaned QLoRA instruction lake: `<ARCHIVE>/training_lake/leads_master.jsonl`
    - Rolling WAL snapshots before large vacuum/checkpoint compactions.

## 2. Thermal & PC Responsiveness Guarantees
- Vector embedding & JSONL dataset writes pause immediately if `thermal_throttled == True` (`GPU >= 74°C` or `CPU >= 88%`) or Laptop battery drops below threshold.
- Foreground reserve (`6 GB` in `Work-Safe`, `4 GB` in `Balanced`) protects the user's primary PC desktop workflow at all times.
