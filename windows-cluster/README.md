# Scraper Cyber-Command Multi-PC & Android Wi-Fi P2P Cluster (`windows-cluster`)

Full-potential local System-RAM scraping cluster (zero 512 MB cap locally!) connecting **all PCs, Laptops, and Android Phones** automatically over Wi-Fi or Tailscale, powered by **cool tiny local LLMs (`qwen2.5:0.5b`/`1.5b`)**, a **local SSD Vector DB**, **RTX 3050 CUDA QLoRA trainer**, **12 parallel engines starting with India**, and a **single-screen 3D Spinning Globe HUD**.

---

## 1. Zero-Config 1-Click Windows Setup
Double-click **`1_CLICK_WINDOWS_SETUP.bat`** on each PC & Laptop:
1. Installs dependencies & detects active Wi-Fi IP + **real MAC address automatically** (for Wake-on-LAN).
2. Auto-discovers any running cluster PC over Wi-Fi (`UDP :49152`), assigns conflict-free `NODE_ID`, opens firewall ports (`8000/TCP`, `5003/TCP`, `49152/UDP`), and pulls the exact cool tiny LLM (`0.5b` laptop / `1.5b` desktop).
3. Creates Desktop shortcut **`Scraper Cyber Command`**, registers Boot + Laptop Wake reconnect, and launches a clean borderless Desktop App window.

---

## 2. 1-Click Android App (PWA + Termux Worker)
1. **Monitor & Control App on Phone:** Open `http://<PC_WIFI_IP>:8000` in Android Chrome and tap **Add to Home Screen** (installs as full-screen Cyber Command PWA with live 3D Globe, Wake-on-LAN, concurrency sliders, and RAG Q&A).
2. **Phone Compute Worker (Uses Phone's 4G/Wi-Fi IP):** Open Termux on Android and run ONE line (copyable directly from clicking **`+ Android / PC`** in the top bar):
   ```sh
   curl -s http://<PC_WIFI_IP>:8000/android/install.sh | sh
   ```

---

## 3. Main PC Work-Friendly + Zero-Bottleneck Modes
Switch modes live right from the top bar without restarting:
- **`Work-Safe`**: Reserves **6 GB RAM + CPU headroom** so your main PC stays snappy & ultra-cool while browsing or coding.
- **`Balanced`**: Unlocks **`local_10gb_ultraturbo` (`6–10 GB` V8 heap, 3 parallel zone slots/PC)** with thermal protection (`<= 74°C`).
- **`Turbo RAM`**: Unlocks **up to 12–14 GB System RAM, 4–6 parallel zone slots/PC, 16 engine concurrency** across all 12 engines (`gosom`, `gmapDirect`, `justdial`, `sulekha`, `indiaMart`, `practo`, `nppes`, `intlReg`, `yellowpages`, `osmPoi`, `serp`, `socialDork`, `contactExtractor`).
