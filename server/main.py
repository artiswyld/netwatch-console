"""
Netwatch API — the FastAPI side of the console.

Serves the JSON the SPA polls (host resources, traffic rate, WireGuard peers,
users, encrypted runs, crypto posture) and, once `bun run build` has produced
`dist/client`, serves the console itself so the whole suite runs on one port:

    py -3 -m pip install -r server/requirements.txt
    py -3 -m uvicorn server.main:app --port 8000
    open http://127.0.0.1:8000

Host metrics (CPU, memory, disk, network rate) are read from psutil when it is
installed. The WireGuard inventory is read from `wg show` when available;
otherwise it comes from the JSON store in server/data/peers.json, and users,
runs and certificates are seeded demo records.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import random
import shutil
import socket
import subprocess
import threading
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

try:  # imported as a package under uvicorn, or as a script
    from . import gpu as gpu_lab
    from . import netscan, nettools
except ImportError:  # pragma: no cover - `python server/main.py`
    import gpu as gpu_lab  # type: ignore[no-redef]
    import netscan  # type: ignore[no-redef]
    import nettools  # type: ignore[no-redef]

try:  # metrics are optional: the API still answers without psutil
    import psutil
except Exception:  # pragma: no cover - exercised on minimal installs
    psutil = None

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
PEER_STORE = DATA / "peers.json"
VM_STORE = DATA / "vms.json"
VPN_STORE = DATA / "vpn.json"
DIST = ROOT.parent / "dist" / "client"

POLL_SECONDS = 2.0
HISTORY = 90
HOUR = 3_600_000
MIN = 60_000

CIPHERS = ["AES-256-GCM", "CHACHA20-POLY1305", "AES-192-GCM"]
NODES = ["fra-1", "fra-2", "lon-1", "sfo-1", "ams-1"]


def key_for(seed: str) -> str:
    """A stable 44-char stand-in for a WireGuard public key."""
    return base64.b64encode(hashlib.sha256(seed.encode()).digest()).decode()


def now_ms() -> int:
    return int(time.time() * 1000)


# --- seed inventory -------------------------------------------------------

PEER_SEED = [
    ("ops-gateway", "fra-1", "198.51.100.7:51820", ["10.8.0.2/32", "10.8.1.0/24"]),
    ("laptop-jw", "home-3", "203.0.113.44:49712", ["10.8.0.11/32"]),
    ("ci-runner-01", "fra-2", "198.51.100.19:51820", ["10.8.0.21/32"]),
    ("ci-runner-02", "fra-2", "198.51.100.20:51820", ["10.8.0.22/32"]),
    ("edge-lon", "lon-1", "192.0.2.88:51820", ["10.9.0.0/24"]),
    ("edge-sfo", "sfo-1", "192.0.2.140:51820", ["10.10.0.0/24"]),
    ("phone-mk", "mobile", "203.0.113.91:33108", ["10.8.0.44/32"]),
    ("audit-box", "ams-1", "198.51.100.62:51820", ["10.8.0.60/32"]),
]

USER_SEED = [
    ("J. WYLD", "PLATFORM", 8, "active"),
    ("A. OKAFOR", "PLATFORM", 8, "active"),
    ("M. KOVACS", "SECURITY", 6, "active"),
    ("T. IBRAHIM", "DATA", 12, "active"),
    ("R. NOVAK", "DATA", 12, "idle"),
    ("S. LEE", "SUPPORT", 4, "active"),
    ("D. FERRER", "SUPPORT", 4, "idle"),
    ("K. ADEYEMI", "SRE", 10, "active"),
    ("P. HALVORSEN", "SRE", 10, "active"),
    ("L. DUBOIS", "SECURITY", 6, "blocked"),
    ("C. RAMIREZ", "PLATFORM", 8, "idle"),
    ("N. TANAKA", "SRE", 10, "active"),
]

RUN_SEED = [
    ("NIGHTLY-INDEX", "fra-1", "AES-256-GCM", "running"),
    ("KEY-ROTATE", "fra-2", "AES-256-GCM", "sealed"),
    ("ARCHIVE-SEAL", "lon-1", "CHACHA20-POLY1305", "sealed"),
    ("LEDGER-COMPACT", "ams-1", "AES-192-GCM", "sealed"),
    ("SCAN-SWEEP", "sfo-1", "AES-256-GCM", "failed"),
    ("SNAPSHOT-SYNC", "fra-2", "CHACHA20-POLY1305", "sealed"),
    ("AUDIT-PASS", "lon-1", "AES-256-GCM", "sealed"),
    ("LOG-SEAL", "ams-1", "AES-256-GCM", "sealed"),
    ("BACKUP-VERIFY", "sfo-1", "AES-192-GCM", "sealed"),
]

# Guests and the addresses each one can be switched onto:
# (id, network, kind, ip, gateway, mac)
VM_SEED = [
    (
        "db-01",
        "POSTGRES PRIMARY",
        "fra-1",
        "running",
        [
            ("br-lab", "BRIDGED", "bridge-lab", "10.20.0.11/24", "10.20.0.1", "52:54:00:9a:11:01"),
            ("nat-uplink", "NAT", "virbr0", "192.168.122.11/24", "192.168.122.1", "52:54:00:9a:11:02"),
            ("vlan20", "HOST-ONLY", "vboxnet2", "10.30.20.11/24", "10.30.20.1", "52:54:00:9a:11:03"),
        ],
    ),
    (
        "api-01",
        "API FRONTEND",
        "fra-2",
        "running",
        [
            ("br-lab", "BRIDGED", "bridge-lab", "10.20.0.21/24", "10.20.0.1", "52:54:00:9a:21:01"),
            ("nat-uplink", "NAT", "virbr0", "192.168.122.21/24", "192.168.122.1", "52:54:00:9a:21:02"),
            ("dmz", "MACVLAN", "dmz-vlan", "172.16.4.21/24", "172.16.4.1", "52:54:00:9a:21:03"),
        ],
    ),
    (
        "api-02",
        "API FRONTEND",
        "fra-2",
        "running",
        [
            ("br-lab", "BRIDGED", "bridge-lab", "10.20.0.22/24", "10.20.0.1", "52:54:00:9a:22:01"),
            ("nat-uplink", "NAT", "virbr0", "192.168.122.22/24", "192.168.122.1", "52:54:00:9a:22:02"),
            ("dmz", "MACVLAN", "dmz-vlan", "172.16.4.22/24", "172.16.4.1", "52:54:00:9a:22:03"),
        ],
    ),
    (
        "build-01",
        "CI RUNNER",
        "lon-1",
        "running",
        [
            ("br-lab", "BRIDGED", "bridge-lab", "10.20.0.31/24", "10.20.0.1", "52:54:00:9a:31:01"),
            ("nat-uplink", "NAT", "virbr0", "192.168.122.31/24", "192.168.122.1", "52:54:00:9a:31:02"),
            ("iso-lab", "HOST-ONLY", "vboxnet7", "10.30.40.31/24", "10.30.40.1", "52:54:00:9a:31:03"),
        ],
    ),
    (
        "lab-07",
        "MALWARE LAB",
        "ams-1",
        "paused",
        [
            ("iso-lab", "HOST-ONLY", "vboxnet7", "10.30.40.71/24", "10.30.40.1", "52:54:00:9a:71:01"),
            ("nat-uplink", "NAT", "virbr0", "192.168.122.71/24", "192.168.122.1", "52:54:00:9a:71:02"),
            ("br-sink", "BRIDGED", "bridge-sink", "10.99.0.71/24", "10.99.0.1", "52:54:00:9a:71:03"),
        ],
    ),
    (
        "edge-03",
        "HONEYPOT",
        "sfo-1",
        "stopped",
        [
            ("dmz", "MACVLAN", "dmz-vlan", "172.16.4.31/24", "172.16.4.1", "52:54:00:9a:33:01"),
            ("nat-uplink", "NAT", "virbr0", "192.168.122.131/24", "192.168.122.1", "52:54:00:9a:33:02"),
        ],
    ),
]

EVENT_POOL = [
    ("warn", "WG-HS", "NO HANDSHAKE IN 180S FROM peer edge-lon", "wg0"),
    ("info", "KEY-ROT", "SESSION KEY ROTATED FOR SEALED RUN", "vault"),
    ("crit", "LOSS", "PACKET LOSS ABOVE 4 PERCENT ON eth0 / SPINE-2", "eth0"),
    ("info", "PEER-UP", "PEER phone-mk RE-ESTABLISHED TUNNEL", "wg1"),
    ("warn", "CPU", "CPU SUSTAINED ABOVE 85 PERCENT FOR 60S", "host"),
    ("info", "QUOTA", "USER AT 78 PERCENT OF DAILY QUOTA", "users"),
    ("warn", "TLS", "CERTIFICATE vault.netwatch.internal EXPIRES IN 9 DAYS", "vault"),
    ("crit", "DROP", "INTERFACE tun-eu IS DOWN / ROUTE WITHDRAWN", "tun-eu"),
    ("info", "SEAL", "RUN SEALED, 1.8 GB ENCRYPTED AT 1.4 GBPS", "vault"),
    ("warn", "SCAN", "PORT SCAN FROM 203.0.113.191 BLOCKED AT EDGE", "eth0"),
]


class PeerIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    node: str = "fra-1"
    allowed: str = ""
    endpoint: str = ""


class PeerPatch(BaseModel):
    enabled: bool


class UserPatch(BaseModel):
    blocked: bool


class GpuPatch(BaseModel):
    active: str = Field(min_length=1, max_length=24)


class GpuRunIn(BaseModel):
    bench: str = Field(min_length=1, max_length=16)
    score: float = Field(gt=0, le=1e12)
    ms: float = Field(ge=0, le=600_000)
    gpu: str = Field(default="", max_length=120)
    profile: str = Field(default="stock", max_length=24)


class ToolIn(BaseModel):
    tool: str = Field(min_length=1, max_length=32)
    target: str = Field(min_length=1, max_length=300)


class VpnPatch(BaseModel):
    provider: str | None = None
    killSwitch: bool | None = None


class SwitchIn(BaseModel):
    net: str = Field(min_length=1, max_length=64)


class RunIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    node: str = "fra-1"
    cipher: str = "AES-256-GCM"


# --- state ----------------------------------------------------------------


def load_peers() -> list[dict[str, Any]]:
    if PEER_STORE.exists():
        try:
            raw = json.loads(PEER_STORE.read_text(encoding="utf-8"))
            if isinstance(raw, list) and raw:
                return raw
        except (OSError, ValueError):
            pass
    peers = []
    rng = random.Random(20261208)
    for i, (name, node, endpoint, allowed) in enumerate(PEER_SEED):
        peers.append(
            {
                "id": f"peer-{i + 1}",
                "name": name,
                "node": node,
                "pubkey": key_for(name + endpoint),
                "endpoint": endpoint,
                "allowed": allowed,
                "rx": int(4.2e9 * (0.3 + rng.random() * 1.6)),
                "tx": int(1.6e9 * (0.3 + rng.random() * 1.6)),
                "handshake": now_ms() - int(rng.random() * 190_000),
                "enabled": i != 5,
                "created": now_ms() - int((10 + rng.random() * 300) * 24 * HOUR),
            }
        )
    save_peers(peers)
    return peers


def save_peers(peers: list[dict[str, Any]]) -> None:
    try:
        DATA.mkdir(parents=True, exist_ok=True)
        PEER_STORE.write_text(json.dumps(peers, indent=2), encoding="utf-8")
    except OSError:
        pass


def load_vms() -> list[dict[str, Any]]:
    """The guest inventory, with the address each VM is currently switched to."""
    if VM_STORE.exists():
        try:
            raw = json.loads(VM_STORE.read_text(encoding="utf-8"))
            if isinstance(raw, list) and raw:
                return raw
        except (OSError, ValueError):
            pass
    rng = random.Random(20261208)
    vms = []
    for i, (name, role, node, status, links) in enumerate(VM_SEED):
        nets = [
            {"id": lid, "kind": kind, "network": network, "ip": ip, "gw": gw, "mac": mac}
            for lid, kind, network, ip, gw, mac in links
        ]
        vms.append(
            {
                "id": f"vm-{i + 1}",
                "name": name,
                "role": role,
                "node": node,
                "state": status,
                "cpu": round(8 + rng.random() * 62, 1),
                "mem": round(22 + rng.random() * 58, 1),
                "active": nets[0]["id"],
                "switched": now_ms() - int((3 + rng.random() * 260) * MIN),
                "switches": 1 + rng.randrange(6),
                "nets": nets,
            }
        )
    save_vms(vms)
    return vms


def save_vms(vms: list[dict[str, Any]]) -> None:
    try:
        DATA.mkdir(parents=True, exist_ok=True)
        VM_STORE.write_text(json.dumps(vms, indent=2), encoding="utf-8")
    except OSError:
        pass


OPENVPN_SEED = [
    ("J. WYLD", "10.9.0.41", "203.0.113.44:52014"),
    ("A. OKAFOR", "10.9.0.42", "198.51.100.23:44117"),
    ("M. KOVACS", "10.9.0.43", "192.0.2.77:60122"),
    ("T. IBRAHIM", "10.9.0.44", "203.0.113.90:51888"),
    ("K. ADEYEMI", "10.9.0.45", "198.51.100.88:50901"),
]

VPN_PROVIDERS = ("wireguard", "openvpn")


def default_vpn() -> dict[str, Any]:
    """Which stack is in charge, and the settings of both."""
    rng = random.Random(20261208)
    sessions = [
        {
            "id": f"ovpn-{i + 1}",
            "user": user,
            "virtual": virtual,
            "real": real,
            "proto": "UDP",
            "started": now_ms() - int((6 + rng.random() * 300) * MIN),
            "rx": int(3.4e9 * (0.2 + rng.random() * 0.9)),
            "tx": int(1.1e9 * (0.2 + rng.random() * 0.9)),
        }
        for i, (user, virtual, real) in enumerate(OPENVPN_SEED)
    ]
    return {
        "provider": "wireguard",
        "killSwitch": True,
        "wireguard": {
            "proto": "UDP",
            "port": 51820,
            "mtu": 1420,
            "cipher": "CHACHA20-POLY1305",
            "dns": "10.8.0.1",
            "keepalive": 25,
        },
        "openvpn": {
            "proto": "UDP",
            "port": 1194,
            "cipher": "AES-256-GCM",
            "auth": "SHA256",
            "tls": "TLS 1.3 / X25519",
            "dns": "10.9.0.1",
            "push": "10.9.0.0/24, 10.20.0.0/16, 10.30.0.0/16",
        },
        "sessions": sessions,
    }


def load_vpn() -> dict[str, Any]:
    if VPN_STORE.exists():
        try:
            raw = json.loads(VPN_STORE.read_text(encoding="utf-8"))
            if isinstance(raw, dict) and raw.get("provider") in VPN_PROVIDERS:
                return raw
        except (OSError, ValueError):
            pass
    vpn = default_vpn()
    save_vpn(vpn)
    return vpn


def save_vpn(vpn: dict[str, Any]) -> None:
    try:
        DATA.mkdir(parents=True, exist_ok=True)
        VPN_STORE.write_text(json.dumps(vpn, indent=2), encoding="utf-8")
    except OSError:
        pass


def wg_peers() -> list[dict[str, Any]] | None:
    """Read live peers from `wg show` if the tool and a tunnel are present."""
    if not shutil.which("wg"):
        return None
    try:
        out = subprocess.run(["wg", "show", "all", "dump"], capture_output=True, text=True, timeout=2)
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0 or not out.stdout.strip():
        return None
    peers: list[dict[str, Any]] = []
    for line in out.stdout.splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) < 8:
            continue
        handshake_s = int(cols[4] or 0)
        peers.append(
            {
                "id": f"wg-{cols[1][:8]}",
                "name": f"wg-{cols[1][:8].lower()}",
                "node": socket.gethostname().lower(),
                "pubkey": cols[1],
                "endpoint": cols[2] or "dynamic",
                "allowed": [a for a in cols[3].split(",") if a] or ["0.0.0.0/0"],
                "rx": int(cols[5] or 0),
                "tx": int(cols[6] or 0),
                "handshake": handshake_s * 1000,
                "enabled": True,
                "created": now_ms(),
            }
        )
    return peers or None


class State:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.rng = random.Random(424242)
        self.peers = load_peers()
        self.vms = load_vms()
        self.vpn = load_vpn()
        self.started = time.time()
        self.history: deque[dict[str, float]] = deque(maxlen=HISTORY)
        self.last_net: tuple[float, int, int] | None = None
        self.rx_rate = 0.0
        self.tx_rate = 0.0
        self.seq = 2290
        self.users = [
            {
                "id": f"u{100 + i}",
                "user": user,
                "dept": dept,
                "sessions": 0 if status == "blocked" else 1 + self.rng.randrange(4),
                "rx": int(quota * 1e9 * (0.08 + self.rng.random() * 0.6)),
                "tx": int(quota * 1e9 * (0.03 + self.rng.random() * 0.22)),
                "quota": quota * 1_000_000_000,
                "status": status,
            }
            for i, (user, dept, quota, status) in enumerate(USER_SEED)
        ]
        self.runs = [
            {
                "id": f"job-{self.seq - i}",
                "name": name,
                "node": node,
                "cipher": cipher,
                "keyId": f"k-{0x2000 + i * 7:x}",
                "status": status,
                "started": now_ms() - (i + 1) * 11 * MIN - self.rng.randrange(4 * MIN),
                "durationMs": self.rng.randrange(900_000) + 20_000,
                "bytes": int(self.rng.random() * 3.2e9) + 200_000_000,
            }
            for i, (name, node, cipher, status) in enumerate(RUN_SEED)
        ]
        self.alerts = [
            {
                "id": f"ev-{i}",
                "at": now_ms() - i * 4 * MIN - self.rng.randrange(90_000),
                "level": level,
                "code": code,
                "text": text,
                "src": src,
            }
            for i, (level, code, text, src) in enumerate(EVENT_POOL[:7])
        ]
        self.certs = [
            {"name": "vault.netwatch.internal", "kind": "TLS SERVER", "issuer": "NETWATCH-CA-2", "expires": now_ms() + 9 * 24 * HOUR, "fp": "4B:9E:2C:71:AA:10:FF:03"},
            {"name": "console.netwatch.internal", "kind": "TLS SERVER", "issuer": "NETWATCH-CA-2", "expires": now_ms() + 148 * 24 * HOUR, "fp": "7D:11:84:B0:C2:56:39:EE"},
            {"name": "wg-mesh.netwatch.internal", "kind": "MTLS PEER", "issuer": "MESH-ROOT-1", "expires": now_ms() + 41 * 24 * HOUR, "fp": "A0:33:F9:5D:6B:22:14:9C"},
            {"name": "backup.netwatch.internal", "kind": "TLS CLIENT", "issuer": "NETWATCH-CA-2", "expires": now_ms() + 302 * 24 * HOUR, "fp": "FE:02:9B:47:12:C8:6D:51"},
        ]
        self.keys = [
            {
                "id": f"k-{0x2000 + i * 7:x}",
                "algo": CIPHERS[i % len(CIPHERS)],
                "created": now_ms() - (i * 7 + 2) * 24 * HOUR,
                "state": "active" if i == 0 else "standby" if i < 3 else "retired",
            }
            for i in range(5)
        ]
        self.handshakes = [
            {"proto": "TLS 1.3", "ok": 184_232, "fail": 41},
            {"proto": "WIREGUARD", "ok": 12_408, "fail": 7},
            {"proto": "SSH", "ok": 908, "fail": 12},
        ]
        self.key_age_h = 37.0
        if psutil is not None:
            psutil.cpu_percent(interval=None)  # prime the first delta

    # -- sampling ---------------------------------------------------------

    def sample(self) -> None:
        net = None
        if psutil is not None:
            try:
                net = psutil.net_io_counters()
            except Exception:
                net = None
        t = time.time()
        if psutil is not None and net is not None and self.last_net is not None:
            prev_t, prev_rx, prev_tx = self.last_net
            span = max(0.2, t - prev_t)
            self.rx_rate = max(0.0, (net.bytes_recv - prev_rx) / span)
            self.tx_rate = max(0.0, (net.bytes_sent - prev_tx) / span)
        else:
            base = 58e6 * (1 + 0.16 * __import__("math").sin(t / 7.3))
            self.rx_rate = base * (0.95 + self.rng.random() * 0.1)
            self.tx_rate = self.rx_rate * 0.38
        if net is not None:
            self.last_net = (t, net.bytes_recv, net.bytes_sent)

        frac = 0.6
        self.key_age_h += POLL_SECONDS / 3600
        for run in self.runs:
            if run["status"] != "running":
                continue
            run["durationMs"] = now_ms() - run["started"]
            run["bytes"] = int(run["durationMs"] * 1.4e6)
            if run["durationMs"] > 240_000:
                run["status"] = "sealed"
        for user in self.users:
            if user["status"] == "active":
                user["rx"] += int(self.rng.random() * 5e6)
                user["tx"] += int(self.rng.random() * 1.8e6)
        for vm in self.vms:
            if vm["state"] != "running":
                continue
            vm["cpu"] = round(max(2.0, min(97.0, vm["cpu"] + (self.rng.random() - 0.5) * 4)), 1)
            vm["mem"] = round(max(4.0, min(98.0, vm["mem"] + (self.rng.random() - 0.5) * 1.5)), 1)
        for session in self.vpn.get("sessions", []):
            session["rx"] += int(self.rng.random() * 3e6)
            session["tx"] += int(self.rng.random() * 1.2e6)
        for peer in self.peers:
            if not peer["enabled"]:
                continue
            if peer["handshake"] > now_ms() - 240_000:
                peer["rx"] += int(1.2e6 + self.rng.random() * 5e6)
                peer["tx"] += int(4e5 + self.rng.random() * 2e6)
                if self.rng.random() > 0.72:
                    peer["handshake"] = now_ms()
        live = wg_peers()
        if live:
            self.peers = live
        if self.rng.random() < frac / 12:
            level, code, text, src = EVENT_POOL[self.rng.randrange(len(EVENT_POOL))]
            self.alerts.insert(0, {"id": f"ev-{now_ms()}", "at": now_ms(), "level": level, "code": code, "text": text, "src": src})
            del self.alerts[40:]
        if self.rng.random() < 0.05:
            self.handshakes = [
                {**h, "ok": h["ok"] + self.rng.randrange(900), "fail": h["fail"] + (1 if self.rng.random() > 0.9 else 0)}
                for h in self.handshakes
            ]

        cpu, mem, swap, disk, temp, load = self._resources()
        self.history.append(
            {
                "t": now_ms(),
                "rx": self.rx_rate,
                "tx": self.tx_rate,
                "cpu": cpu,
                "mem": mem,
                "users": float(sum(1 for u in self.users if u["status"] == "active")),
                "lat": 8.4 + self.rng.random() * 2.6,
            }
        )

    def _resources(self) -> tuple[float, float, float, float, float | None, list[float]]:
        if psutil is not None:
            try:
                vm = psutil.virtual_memory()
                sw = psutil.swap_memory()
                disk = psutil.disk_usage(os.path.abspath(os.sep))
                temp = None
                if hasattr(psutil, "sensors_temperatures"):
                    temps = psutil.sensors_temperatures() or {}
                    for entries in temps.values():
                        if entries:
                            temp = float(entries[0].current)
                            break
                load = list(os.getloadavg()) if hasattr(os, "getloadavg") else [0.0, 0.0, 0.0]
                return (
                    float(psutil.cpu_percent(interval=None)),
                    float(vm.percent),
                    float(sw.percent),
                    float(disk.percent),
                    temp,
                    [float(x) for x in load],
                )
            except Exception:
                pass
        t = time.time()
        cpu = 38 + 16 * __import__("math").sin(t / 13)
        mem = 61 + 9 * __import__("math").sin(t / 29)
        return (max(2.0, cpu), max(5.0, mem), 8.0, 71.6, 51.0, [3.2, 2.9, 2.6])

    # -- snapshot ---------------------------------------------------------

    def snapshot(self) -> dict[str, Any]:
        with self.lock:
            cpu, mem, swap, disk, temp, load = self._resources()
            peers = self.peers
            run_total = sum(r["bytes"] for r in self.runs)
            return {
                "ts": now_ms(),
                "host": socket.gethostname(),
                "source": "fastapi",
                "resources": {
                    "cpu": cpu,
                    "mem": mem,
                    "swap": swap,
                    "disk": disk,
                    "temp": temp,
                    "cores": os.cpu_count() or 1,
                    "load": load,
                    "uptime": (time.time() - (psutil.boot_time() if psutil else self.started)),
                    "procs": len(psutil.pids()) if psutil else 412,
                },
                "traffic": {
                    "rx": self.rx_rate,
                    "tx": self.tx_rate,
                    "pps": int(self.rx_rate / 940),
                    "latency": 8.4 + self.rng.random() * 2.6,
                    "loss": max(0.0, 0.04 + 0.4 * __import__("math").sin(time.time() / 9)),
                    "conc": 240 + int(60 * __import__("math").sin(time.time() / 9)),
                },
                "ifaces": self._ifaces(),
                "peers": peers,
                "vpn": self.vpn,
                "vms": self.vms,
                "users": self.users,
                "alerts": self.alerts[:40],
                "runs": self.runs,
                "crypto": {
                    "cipher": "AES-256-GCM",
                    "kdf": "HKDF-SHA512",
                    "tls": "TLS 1.3 / X25519",
                    "keyAgeH": int(self.key_age_h),
                    "rotateInH": max(0, 48 - int(self.key_age_h)),
                    "handshakes": self.handshakes,
                    "certs": self.certs,
                    "keys": self.keys,
                },
                "ledger": {"bytes": run_total},
            }

    def _ifaces(self) -> list[dict[str, Any]]:
        rows = []
        if psutil is not None:
            try:
                addrs = psutil.net_if_addrs()
                stats = psutil.net_if_stats()
                io = psutil.net_io_counters(pernic=True)
                for name, counters in io.items():
                    st = stats.get(name)
                    rows.append(
                        {
                            "name": name,
                            "rx": float(self.rx_rate / max(1, len(io))) if st and st.isup else 0.0,
                            "tx": float(self.tx_rate / max(1, len(io))) if st and st.isup else 0.0,
                            "state": "up" if st and st.isup else "down",
                            "mtu": int(st.mtu) if st else 1500,
                            "addrs": [a.address for a in addrs.get(name, [])][:3],
                            "totalRx": counters.bytes_recv,
                            "totalTx": counters.bytes_sent,
                        }
                    )
                if rows:
                    return rows[:8]
            except Exception:
                rows = []
        return [
            {"name": "wg0", "rx": self.rx_rate, "tx": self.tx_rate, "state": "up", "mtu": 1420, "addrs": ["10.8.0.1/24"]},
            {"name": "wg1", "rx": self.rx_rate * 0.3, "tx": self.tx_rate * 0.3, "state": "up", "mtu": 1420, "addrs": ["10.9.0.1/24", "10.10.0.1/24"]},
            {"name": "eth0", "rx": self.rx_rate * 0.6, "tx": self.tx_rate * 0.6, "state": "up", "mtu": 1500, "addrs": ["198.51.100.7/24"]},
            {"name": "tun-eu", "rx": 0.0, "tx": 0.0, "state": "down", "mtu": 1380, "addrs": ["10.30.0.1/30"]},
        ]


state = State()
scanner = netscan.Scanner()


def sampler() -> None:
    while True:
        try:
            with state.lock:
                state.sample()
        except Exception:
            pass
        time.sleep(POLL_SECONDS)


# --- app ------------------------------------------------------------------

@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    with state.lock:
        state.sample()
    threading.Thread(target=sampler, name="netwatch-sampler", daemon=True).start()
    yield


app = FastAPI(title="Netwatch API", version="2.4.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o for o in os.getenv("NETWATCH_ORIGINS", "*").split(",") if o],
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "psutil": psutil is not None, "wg": shutil.which("wg") is not None}


@app.get("/api/telemetry")
def telemetry() -> dict[str, Any]:
    return state.snapshot()


@app.get("/api/series")
def series(points: int = HISTORY) -> dict[str, Any]:
    with state.lock:
        rows = list(state.history)[-max(1, min(points, HISTORY)):]
    return {"points": rows}


@app.get("/api/peers")
def peers() -> list[dict[str, Any]]:
    with state.lock:
        return state.peers


@app.post("/api/peers", status_code=201)
def add_peer(peer: PeerIn) -> dict[str, Any]:
    with state.lock:
        used = {ip for p in state.peers for ip in p["allowed"]}
        allowed = peer.allowed.strip()
        if not allowed:
            allowed = next((f"10.8.0.{i}/32" for i in range(2, 250) if f"10.8.0.{i}/32" not in used), "10.8.0.99/32")
        record = {
            "id": f"peer-{now_ms()}",
            "name": peer.name.strip().lower().replace(" ", "-"),
            "node": peer.node or "fra-1",
            "pubkey": key_for(peer.name + str(now_ms())),
            "endpoint": peer.endpoint or "dynamic",
            "allowed": [allowed],
            "rx": 0,
            "tx": 0,
            "handshake": 0,
            "enabled": True,
            "created": now_ms(),
        }
        state.peers.insert(0, record)
        save_peers(state.peers)
        return record


@app.patch("/api/peers/{peer_id}")
def patch_peer(peer_id: str, patch: PeerPatch) -> dict[str, Any]:
    with state.lock:
        for peer in state.peers:
            if peer["id"] == peer_id:
                peer["enabled"] = patch.enabled
                save_peers(state.peers)
                return peer
    raise HTTPException(status_code=404, detail="unknown peer")


@app.delete("/api/peers/{peer_id}")
def delete_peer(peer_id: str) -> dict[str, Any]:
    with state.lock:
        before = len(state.peers)
        state.peers = [p for p in state.peers if p["id"] != peer_id]
        if len(state.peers) == before:
            raise HTTPException(status_code=404, detail="unknown peer")
        save_peers(state.peers)
    return {"ok": True}


@app.get("/api/scan")
def scan_latest() -> dict[str, Any]:
    """The last probe of this host's subnets, without starting a new one."""
    return scanner.latest()


@app.post("/api/scan")
def scan_now() -> dict[str, Any]:
    """Probe the local private subnets now (ARP + ICMP + TCP connect)."""
    return scanner.refresh(ttl_ms=0)


@app.get("/api/tools")
def tools_list() -> dict[str, Any]:
    return {"tools": nettools.TOOLS}


@app.post("/api/tools/run")
def tools_run(body: ToolIn) -> dict[str, Any]:
    """Run one allowlisted tool against a validated target."""
    try:
        return nettools.run(body.tool, body.target)
    except nettools.ToolError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/gpu")
def gpu_snapshot() -> dict[str, Any]:
    """Adapters the OS reports, vendor readings if a vendor binary exists."""
    return gpu_lab.lab.snapshot()


@app.patch("/api/gpu")
def gpu_active(patch: GpuPatch) -> dict[str, Any]:
    try:
        return gpu_lab.lab.set_active(patch.active)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/gpu/runs")
def gpu_run(body: GpuRunIn) -> dict[str, Any]:
    return gpu_lab.lab.add_run(body.model_dump())


@app.get("/api/vpn")
def vpn() -> dict[str, Any]:
    with state.lock:
        return state.vpn


@app.patch("/api/vpn")
def patch_vpn(patch: VpnPatch) -> dict[str, Any]:
    """Choose the stack in charge, or flip the kill switch."""
    with state.lock:
        if patch.provider is not None:
            if patch.provider not in VPN_PROVIDERS:
                raise HTTPException(status_code=400, detail="unknown provider")
            state.vpn["provider"] = patch.provider
        if patch.killSwitch is not None:
            state.vpn["killSwitch"] = patch.killSwitch
        save_vpn(state.vpn)
        return state.vpn


@app.get("/api/vms")
def vms() -> list[dict[str, Any]]:
    with state.lock:
        return state.vms


@app.post("/api/vms/{vm_id}/switch")
def switch_vm(vm_id: str, body: SwitchIn) -> dict[str, Any]:
    """Move a guest onto one of its other addresses and return the new state."""
    with state.lock:
        for vm in state.vms:
            if vm["id"] != vm_id:
                continue
            link = next((n for n in vm["nets"] if n["id"] == body.net), None)
            if link is None:
                raise HTTPException(status_code=404, detail="unknown address")
            if link["id"] != vm["active"]:
                vm["active"] = link["id"]
                vm["switched"] = now_ms()
                vm["switches"] += 1
                state.alerts.insert(
                    0,
                    {
                        "id": f"ev-{now_ms()}",
                        "at": now_ms(),
                        "level": "info",
                        "code": "VMSW",
                        "text": f"VM {vm['name'].upper()} SWITCHED TO {link['ip']} ON {link['network'].upper()}",
                        "src": "vms",
                    },
                )
                del state.alerts[40:]
            save_vms(state.vms)
            return vm
    raise HTTPException(status_code=404, detail="unknown vm")


@app.get("/api/users")
def users() -> list[dict[str, Any]]:
    with state.lock:
        return state.users


@app.patch("/api/users/{user_id}")
def patch_user(user_id: str, patch: UserPatch) -> dict[str, Any]:
    with state.lock:
        for user in state.users:
            if user["id"] == user_id:
                user["status"] = "blocked" if patch.blocked else "idle"
                user["sessions"] = 0 if patch.blocked else 1
                return user
    raise HTTPException(status_code=404, detail="unknown user")


@app.get("/api/runs")
def runs() -> list[dict[str, Any]]:
    with state.lock:
        return state.runs


@app.post("/api/runs", status_code=201)
def queue_run(run: RunIn) -> dict[str, Any]:
    with state.lock:
        state.seq += 1
        record = {
            "id": f"job-{state.seq}",
            "name": run.name.strip().upper().replace(" ", "-") or "MANUAL-RUN",
            "node": run.node or "fra-1",
            "cipher": run.cipher if run.cipher in CIPHERS else CIPHERS[0],
            "keyId": state.keys[0]["id"],
            "status": "running",
            "started": now_ms(),
            "durationMs": 0,
            "bytes": 0,
        }
        state.runs.insert(0, record)
        state.alerts.insert(0, {"id": f"ev-{now_ms()}", "at": now_ms(), "level": "info", "code": "RUN", "text": f"RUN {record['id']} STARTED ON {record['node']}", "src": "vault"})
        return record


@app.post("/api/runs/{run_id}/seal")
def seal_run(run_id: str) -> dict[str, Any]:
    with state.lock:
        for run in state.runs:
            if run["id"] == run_id:
                if run["status"] == "running":
                    run["status"] = "sealed"
                    run["durationMs"] = now_ms() - run["started"]
                    run["bytes"] = max(run["bytes"], int(run["durationMs"] * 1.4e6))
                return run
    raise HTTPException(status_code=404, detail="unknown run")


@app.get("/api/crypto")
def crypto() -> dict[str, Any]:
    return state.snapshot()["crypto"]


@app.get("/api/events")
def events() -> list[dict[str, Any]]:
    with state.lock:
        return state.alerts[:40]


@app.get("/api/{path:path}", include_in_schema=False)
def api_not_found(path: str) -> None:
    raise HTTPException(status_code=404, detail="Not found")

# Serve the built console when it exists, so uvicorn alone is the whole app.
if DIST.exists():
    assets = DIST / "assets"
    if assets.exists():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/{path:path}")
    def spa(path: str) -> FileResponse:
        candidate = (DIST / path).resolve()
        if path and candidate.is_file() and DIST.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(DIST / "index.html")
