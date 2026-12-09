# Scraper 4-PC All-Master P2P Windows Cluster (`windows-cluster`)

Runs an identical **All-Master, Peer-to-Peer** distributed scraping node across **3 Desktop PCs + 1 Laptop** over LAN or Tailscale with **zero external databases**, **zero single point of failure**, and **100% power-cut crash safety** (`SQLite WAL + synchronous=FULL`).

Zero files inside `server/`, `local-engine/`, `client/`, `master/`, or `admin/` are modified.

---

## 1. Per-Machine `.env` Configuration

Copy `.env.example` to `.env` on each Windows machine and set only its own identity:

| Machine | `NODE_ID` | `NODE_URL` (LAN or Tailscale) | `PEERS` (other 3 nodes) | `MACHINE_ROLE` |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop PC 1** | `1` | `http://192.168.1.101:8000` | `http://192.168.1.102:8000,http://192.168.1.103:8000,http://192.168.1.104:8000` | `desktop-pc` |
| **Desktop PC 2** | `2` | `http://192.168.1.102:8000` | `http://192.168.1.101:8000,http://192.168.1.103:8000,http://192.168.1.104:8000` | `desktop-pc` |
| **Desktop PC 3** | `3` | `http://192.168.1.103:8000` | `http://192.168.1.101:8000,http://192.168.1.102:8000,http://192.168.1.104:8000` | `desktop-pc` |
| **Laptop 4** | `4` | `http://192.168.1.104:8000` | `http://192.168.1.101:8000,http://192.168.1.102:8000,http://192.168.1.103:8000` | `laptop` |

> **Tip (Tailscale Across Home/Office Networks):** Replace `192.168.1.x` with each machine's `100.x.y.z` Tailscale IP so your laptop keeps syncing even away from the LAN.

Use the **exact same `API_KEY`** across all 4 `.env` files.
If you want clean leads automatically pushed to your live dashboard (`api.scraper.co.in`), set `LIVE_SERVER_URL=https://api.scraper.co.in` and `MASTER_KEY=<your master key>`.

---

## 2. Seeding All Countries & Taxonomies

On Node 1 (or any PC), seed jobs reading directly from `../server/data/atlas/*.json.gz` and `../server/src/taxonomy/`:

```powershell
# Seed primary 5 markets (IN, US, GB, AU, AE) across cities & districts:
python seed_jobs.py --countries IN,US,GB,AU,AE --max-zones 150

# Or seed ALL 11 atlases and ALL zones (0 = unlimited):
python seed_jobs.py --countries ALL --max-zones 0 --max-categories 0
```

Because `job_id` is deterministic (`sha1(country|state|zone|category)`), jobs replicate seamlessly across all 4 peers via `/api/sync/push` and `/api/sync/pull`.

---

## 3. Running Automatically at Windows Boot

### Option A — Automated PowerShell + Task Scheduler (Built into Windows)
Run PowerShell **as Administrator** inside `windows-cluster\`:

```powershell
.\install_windows.ps1 -NodeId 1 -RegisterBootTask
```

This opens port `8000/TCP` in Windows Firewall and registers a `SYSTEM` startup task that launches `node.py`, stays running even on laptop battery (`-DontStopIfGoingOnBatteries`), and auto-restarts 999 times on any crash.

### Option B — NSSM Windows Service (Recommended for Headless 24/7 Servers)
Download `nssm.exe` into `C:\nssm\nssm.exe`, then run as Administrator:

```bat
nssm install ScraperClusterNode C:\Users\manoj\AppData\Local\Programs\Python\Python311\python.exe "-m uvicorn node:app --host 0.0.0.0 --port 8000"
nssm set ScraperClusterNode AppDirectory C:\Users\manoj\Desktop\scraper\windows-cluster
nssm set ScraperClusterNode AppEnvironmentExtra PYTHONUTF8=1
nssm set ScraperClusterNode AppExit Default Restart
nssm set ScraperClusterNode AppRestartDelay 3000
nssm set ScraperClusterNode Start SERVICE_AUTO_START
nssm start ScraperClusterNode
```

---

## 4. Hardware BIOS Power-Cut Setting (Crucial!)

In BIOS/UEFI on each of your 3 Desktop PCs, set:
- **Restore on AC Power Loss -> `Power On`**

When electricity comes back after a blackout:
1. Windows boots automatically.
2. `node.py` opens SQLite in `WAL + synchronous=FULL` (zero corruption).
3. Startup `GET /api/sync/pull` catches up on any leads scraped by your Laptop / surviving PCs while that PC was off.
4. Coordinator resumes or unlocks any interrupted jobs at the exact saved 25-record `checkpoint_json`.

Open **`http://localhost:8000`** on ANY of the 4 computers to view the live cluster dashboard.
