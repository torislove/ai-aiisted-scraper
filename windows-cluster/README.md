# Scraper Multi-Device, Cool Dual-LLM & All-Engine P2P Cluster (`windows-cluster`)

Turns your **3 Desktop PCs + 1 Laptop + Any Extra PCs or Android Phones** into a self-healing, **100% power-cut-proof** All-Master P2P cluster using tiny cool-running local LLMs (`qwen2.5:0.5b` / `qwen2.5:1.5b`), a local Vector Database, and all 12 built-in scraper engines — with **zero modifications** to your deployed apps.

---

## 1. Fleet Hardware Profiles (Automatic Cooling & Thermal Guard)

| Machine | Specs | Auto-Selected LLM & Vector Role | Thermal Ceiling |
| :--- | :--- | :--- | :--- |
| **PC #1** | 18-Core Intel · 31.3 GB RAM · 1 TB SSD | Coordinator + Central Vector DB + `qwen2.5:1.5b` Monitor | CPU `< 88%` |
| **PC #2** | i7-7700 · 16 GB · RTX 3050 (6 GB CUDA) | All 12 Scrapers + **4-bit QLoRA Trainer** (`trainer_cuda.py`) | GPU `<= 74°C` |
| **PC #3** | i5-9500 · 16 GB · RX 580 (8 GB AMD) | All 12 Scrapers + **Ollama Vulkan** (`OLLAMA_VULKAN=1`) | CPU `< 88%` |
| **Laptop #4** | i7-10870H · 16 GB · GTX 1650 Ti (4 GB) | **Wake-Worker** (`qwen2.5:0.5b`, max 4 zones, AC-aware) | GPU `<= 72°C` |
| **Mobile #5..N** | Android (Termux) via `mobile_worker.py` | Lightweight HTTP/OSM/SERP/Registries over 4G/5G IP | Battery `> 20%` |

---

## 2. One-Command Setup on Any Computer

### Step 1 — Start Primary PC (#1):
Run PowerShell **as Administrator** inside `windows-cluster\`:
```powershell
.\install_windows.ps1 -NodeId 1 -ApiKey "my-secret-key" -PullModels -RegisterBootTask
.\start_node.bat
```

### Step 2 — Attach PC #2 (RTX 3050), PC #3 (RX 580), Laptop #4 (GTX 1650 Ti), or ANY Extra PC:
Simply run ONE command pointing at PC #1's LAN or Tailscale IP:
```powershell
.\install_windows.ps1 -CoordinatorUrl "http://192.168.1.101:8000" -ApiKey "my-secret-key" -PullModels -RegisterBootTask
.\start_node.bat
```
It automatically detects the machine's GPU, pulls the exact cool small model (`0.5b` or `1.5b`), writes `.env`, opens firewall ports `8000` & `5003`, registers Boot + Wake tasks, and joins the cluster via `POST /api/p2p/join`.

### Step 3 — Attach an Android Mobile Worker (Termux):
```bash
pkg install python clang && pip install httpx psutil
python mobile_worker.py --hub http://192.168.1.101:8000 --api-key my-secret-key
```

---

## 3. Running Optional CUDA QLoRA Training on PC #2 (RTX 3050 6 GB)
```powershell
pip install torch transformers peft bitsandbytes datasets
python trainer_cuda.py --dataset training_data/leads_train.jsonl --max-temp 74
```
The trainer automatically checks `nvidia-smi` between micro-steps and pauses whenever RTX 3050 reaches `74°C`.

---

## 4. Seeding India First -> All 11 Countries
```powershell
# India-first high-speed wave (Metros -> States -> Districts -> Cities):
python seed_jobs.py --countries IN,US,GB,AU,AE --max-zones 150

# Full 11-country universe (all 311,349 zones):
python seed_jobs.py --countries ALL --max-zones 0 --max-categories 0
```

Open **`http://localhost:8000`** on any PC or phone on LAN/Tailscale to inspect live nodes, GPU temps, the 12-engine health matrix, Monitor LLM briefings, Vector RAG search, and CSV exports.
