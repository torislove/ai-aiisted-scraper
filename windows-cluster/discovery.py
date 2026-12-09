"""
windows-cluster/discovery.py
Zero-Config Wi-Fi / LAN Auto-Discovery & Active-NIC MAC Detection.
Broadcasts HMAC-signed UDP beacons (port 49152) every 3s so any PC, Laptop,
or Android phone on the same Wi-Fi automatically exchanges IP, URL, and real MAC
address (for Wake-on-LAN) and auto-joins via POST /api/p2p/join without manual IPs.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import ipaddress
import json
import os
import socket
import time
from typing import Any, Callable, Coroutine, Dict, List, Optional

import psutil


BEACON_PORT = int(os.getenv("DISCOVERY_UDP_PORT", "49152"))
_VIRTUAL_IFACE_TOKENS = ("vethernet", "wsl", "hyper-v", "docker", "vmware", "virtualbox", "vbox", "loopback", "isatap", "teredo", "tailscale")


def _is_virtual_iface(name: str) -> bool:
    low = str(name or "").lower()
    return any(tok in low for tok in _VIRTUAL_IFACE_TOKENS)


def detect_lan_network_info(target_host: str = "8.8.8.8") -> Dict[str, Any]:
    """Detects primary physical LAN/Wi-Fi IPv4, MAC, and directed subnet broadcast IP (ignoring WSL/Hyper-V)."""
    lan_ip = ""
    broadcast_ip = "255.255.255.255"
    mac_addr = ""
    iface_name = ""
    ignored_virtual: List[str] = []

    try:
        addrs = psutil.net_if_addrs()
        stats = psutil.net_if_stats()
        candidates: List[tuple[int, str, str, str, str]] = []
        for iface, entries in addrs.items():
            st = stats.get(iface)
            if st is not None and not st.isup:
                continue
            is_virt = _is_virtual_iface(iface)
            ip4 = ""
            netmask = "255.255.255.0"
            mac = ""
            for e in entries:
                addr = str(getattr(e, "address", "") or "")
                fam_name = str(getattr(e.family, "name", "") or e.family)
                if "AF_INET" in fam_name and "6" not in fam_name and addr and not addr.startswith("127.") and not addr.startswith("169.254."):
                    ip4 = addr
                    if getattr(e, "netmask", None):
                        netmask = str(e.netmask)
                elif ("LINK" in fam_name or "PACKET" in fam_name or "-" in addr or ":" in addr) and len(addr) == 17:
                    cand = addr.replace("-", ":").upper()
                    if cand != "00:00:00:00:00:00":
                        mac = cand
            if not ip4:
                continue
            if is_virt:
                ignored_virtual.append(f"{iface}:{ip4}")
                continue
            # Prefer physical Wi-Fi/Ethernet 192.168.x / 10.x over virtual or uncommon ranges
            score = 0
            if "wi-fi" in iface.lower() or "wifi" in iface.lower() or "wlan" in iface.lower():
                score += 50
            elif "ethernet" in iface.lower():
                score += 40
            if ip4.startswith("192.168."):
                score += 30
            elif ip4.startswith("10."):
                score += 20
            bcast = "255.255.255.255"
            try:
                bcast = str(ipaddress.IPv4Network(f"{ip4}/{netmask}", strict=False).broadcast_address)
            except Exception:
                pass
            candidates.append((score, iface, ip4, bcast, mac))

        if candidates:
            candidates.sort(key=lambda x: x[0], reverse=True)
            _, iface_name, lan_ip, broadcast_ip, mac_addr = candidates[0]
    except Exception:
        pass

    if not lan_ip:
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.connect((target_host, 80))
            lan_ip = sock.getsockname()[0]
            sock.close()
        except Exception:
            lan_ip = "127.0.0.1"
        if lan_ip != "127.0.0.1":
            parts = lan_ip.split(".")
            if len(parts) == 4:
                broadcast_ip = f"{parts[0]}.{parts[1]}.{parts[2]}.255"

    if not mac_addr:
        try:
            for iface, entries in psutil.net_if_addrs().items():
                if _is_virtual_iface(iface):
                    continue
                for e in entries:
                    cand = str(getattr(e, "address", "")).replace("-", ":").upper()
                    if len(cand) == 17 and cand.count(":") == 5 and cand != "00:00:00:00:00:00":
                        mac_addr = cand
                        break
                if mac_addr:
                    break
        except Exception:
            pass

    if not mac_addr:
        import uuid

        num = uuid.getnode()
        mac_addr = ":".join(f"{(num >> ele) & 0xFF:02X}" for ele in range(40, -1, -8))

    return {
        "lan_ip": lan_ip or "127.0.0.1",
        "mac_addr": mac_addr,
        "broadcast_ip": broadcast_ip or "255.255.255.255",
        "iface": iface_name,
        "ignored_virtual": ignored_virtual,
    }


def detect_lan_ip_and_mac(target_host: str = "8.8.8.8") -> tuple[str, str]:
    """Finds the active physical LAN/Wi-Fi IPv4 and its exact physical NIC MAC address."""
    info = detect_lan_network_info(target_host)
    return str(info["lan_ip"]), str(info["mac_addr"])


def sign_beacon(payload_bytes: bytes, api_key: str) -> str:
    return hmac.new(api_key.encode("utf-8"), payload_bytes, hashlib.sha256).hexdigest()


class WifiAutoDiscovery:
    def __init__(
        self,
        node_id: int,
        node_url: str,
        api_key: str,
        on_peer_discovered: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]],
    ):
        self.node_id = int(node_id)
        self.node_url = str(node_url).rstrip("/")
        self.api_key = str(api_key or "dev-cluster-key")
        self.on_peer_discovered = on_peer_discovered
        net_info = detect_lan_network_info()
        self.lan_ip = str(net_info["lan_ip"])
        self.mac_addr = str(net_info["mac_addr"])
        self.broadcast_ip = str(net_info["broadcast_ip"])
        self.iface = str(net_info["iface"])
        self.ignored_virtual = list(net_info["ignored_virtual"])
        self.discovered_count = 0

    def build_beacon(self, hw: Dict[str, Any]) -> bytes:
        core = {
            "node_id": self.node_id,
            "node_url": self.node_url,
            "ip": self.lan_ip,
            "mac_addr": hw.get("mac_addr") or self.mac_addr,
            "device_class": hw.get("device_class") or "desktop-pc",
            "gpu_name": hw.get("gpu_name") or "",
            "gpu_vendor": hw.get("gpu_vendor") or "cpu",
            "capabilities": hw.get("capabilities") or [],
            "ts": round(time.time(), 2),
        }
        raw = json.dumps(core, separators=(",", ":"), sort_keys=True).encode("utf-8")
        sig = sign_beacon(raw, self.api_key)
        return json.dumps({"payload": core, "sig": sig}, separators=(",", ":")).encode("utf-8")

    def parse_and_verify(self, packet: bytes) -> Optional[Dict[str, Any]]:
        try:
            obj = json.loads(packet.decode("utf-8"))
            payload = obj.get("payload")
            sig = str(obj.get("sig") or "")
            if not isinstance(payload, dict) or not sig:
                return None
            if int(payload.get("node_id") or 0) == self.node_id and str(payload.get("node_url") or "") == self.node_url:
                return None
            raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
            expected = sign_beacon(raw, self.api_key)
            if not hmac.compare_digest(sig, expected):
                return None
            if abs(time.time() - float(payload.get("ts") or 0.0)) > 60.0:
                return None
            return payload
        except Exception:
            return None

    async def broadcast_loop(self, stop_event: asyncio.Event, get_hw_fn: Callable[[], Dict[str, Any]]) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        try:
            if self.lan_ip and self.lan_ip != "127.0.0.1":
                try:
                    sock.bind((self.lan_ip, 0))
                except Exception:
                    pass
            while not stop_event.is_set():
                try:
                    pkt = self.build_beacon(get_hw_fn())
                    targets = [self.broadcast_ip, "255.255.255.255"]
                    for target_bcast in dict.fromkeys(t for t in targets if t):
                        sock.sendto(pkt, (target_bcast, BEACON_PORT))
                except Exception:
                    pass
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=3.0)
                except asyncio.TimeoutError:
                    pass
        finally:
            sock.close()

    async def listen_loop(self, stop_event: asyncio.Event) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("0.0.0.0", BEACON_PORT))
            sock.setblocking(False)
        except Exception:
            sock.close()
            return

        loop = asyncio.get_running_loop()
        try:
            while not stop_event.is_set():
                try:
                    data = await asyncio.wait_for(loop.sock_recv(sock, 4096), timeout=2.0)
                    peer = self.parse_and_verify(data)
                    if peer:
                        self.discovered_count += 1
                        await self.on_peer_discovered(peer)
                except asyncio.TimeoutError:
                    continue
                except Exception:
                    await asyncio.sleep(0.5)
        finally:
            sock.close()
