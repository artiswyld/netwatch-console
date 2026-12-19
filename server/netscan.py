"""A real probe of this host's own private IPv4 subnets.

Three cheap signals, merged:

* the ARP/neighbour table (`arp -a`), which the OS has already populated,
* an ICMP sweep, one packet per address,
* a TCP connect probe on a short port list, for hosts that drop ICMP.

Only RFC1918 space is ever touched, each subnet is capped at a /24 (254
addresses) and probed with a bounded thread pool, so a scan on a typical host
takes a few seconds and cannot wander off the local network.
"""

from __future__ import annotations

import ipaddress
import platform
import re
import socket
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

try:  # the console already depends on psutil, but never require it here
    import psutil
except Exception:  # pragma: no cover - minimal installs
    psutil = None

PRIVATE = (
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
)

PORTS = (22, 80, 443, 445)
PING_TIMEOUT_MS = 300
PORT_TIMEOUT_S = 0.15
THREADS = 128
MAX_ADDRESSES = 254

# Broadcast and multicast hardware addresses show up in the ARP table but are
# not hosts.
IGNORED_MACS = ("ff:ff:ff:ff:ff:ff", "00:00:00:00:00:00")
IGNORED_MAC_PREFIXES = ("33:33:", "01:00:5e:", "01:80:c2:")

WINDOWS = platform.system() == "Windows"


def local_subnets() -> tuple[list[ipaddress.IPv4Network], list[str]]:
    """Private IPv4 subnets this host is attached to, plus its own addresses."""
    nets: list[ipaddress.IPv4Network] = []
    own: list[str] = []
    if psutil is None:
        return nets, own
    try:
        for _name, addrs in psutil.net_if_addrs().items():
            for addr in addrs:
                if addr.family != socket.AF_INET or not addr.netmask:
                    continue
                try:
                    net = ipaddress.ip_network(f"{addr.address}/{addr.netmask}", strict=False)
                except ValueError:
                    continue
                if net.num_addresses < 4 or net.is_loopback:
                    continue
                if not any(net.subnet_of(private) for private in PRIVATE):
                    continue
                own.append(addr.address)
                if net.prefixlen < 24:  # a wider net is narrowed to the host's /24
                    net = ipaddress.ip_network(f"{addr.address}/24", strict=False)
                if net not in nets:
                    nets.append(net)
    except Exception:
        pass
    return nets, own


def _ping(ip: str) -> float | None:
    """Round-trip in ms, or None. One packet, short timeout."""
    if WINDOWS:
        cmd = ["ping", "-n", "1", "-w", str(PING_TIMEOUT_MS), ip]
    else:
        cmd = ["ping", "-c", "1", "-W", str(max(1, PING_TIMEOUT_MS // 1000)), ip]
    try:
        out = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=PING_TIMEOUT_MS / 1000 + 1.0,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    match = re.search(r"time[=<]\s*([0-9.]+)\s*ms", out.stdout, re.IGNORECASE)
    return float(match.group(1)) if match else 0.0


def _open_ports(ip: str) -> list[int]:
    found: list[int] = []
    for port in PORTS:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(PORT_TIMEOUT_S)
        try:
            if sock.connect_ex((ip, port)) == 0:
                found.append(port)
        except OSError:
            pass
        finally:
            sock.close()
    return found


def _hostname(ip: str, timeout: float = 0.8) -> str | None:
    """Reverse DNS with a hard wall-clock cap, so a dead resolver cannot stall the scan."""
    box: dict[str, str] = {}

    def work() -> None:
        try:
            box["name"] = socket.gethostbyaddr(ip)[0]
        except (OSError, UnicodeError):
            pass

    thread = threading.Thread(target=work, daemon=True)
    thread.start()
    thread.join(timeout)
    return box.get("name")


def _arp_table() -> dict[str, str]:
    try:
        out = subprocess.run(["arp", "-a"], capture_output=True, text=True, timeout=4)
    except (OSError, subprocess.SubprocessError):
        return {}
    table: dict[str, str] = {}
    for line in out.stdout.splitlines():
        # Windows: 192.168.1.1  aa-bb-cc-dd-ee-ff  dynamic
        # BSD/mac : ? (192.168.1.1) at aa:bb:cc:dd:ee:ff on en0 ifscope [ethernet]
        match = re.search(r"(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F]{2}(?:[:-][0-9a-fA-F]{2}){5})", line)
        if not match:
            match = re.search(r"\((\d+\.\d+\.\d+\.\d+)\)\s+at\s+([0-9a-fA-F:]{17})", line)
        if match:
            table[match.group(1)] = match.group(2).replace("-", ":").lower()
    return table


def _ignored(host: dict[str, Any]) -> bool:
    mac = (host.get("mac") or "").lower()
    if mac in IGNORED_MACS or any(mac.startswith(prefix) for prefix in IGNORED_MAC_PREFIXES):
        return True
    return host["ip"].endswith(".255") or host["ip"].endswith(".0")


def _probe(ip: str, in_arp: bool) -> dict[str, Any] | None:
    """An ARP entry means the switch has seen the host, so skip the ICMP wait."""
    if in_arp:
        ports = _open_ports(ip)
        return {
            "ip": ip,
            "mac": None,
            "hostname": None,
            "rtt": None,
            "ports": ports,
            "via": "ARP+TCP" if ports else "ARP",
        }
    rtt = _ping(ip)
    if rtt is None:
        return None
    ports = _open_ports(ip)
    return {
        "ip": ip,
        "mac": None,
        "hostname": None,
        "rtt": rtt,
        "ports": ports,
        "via": "PING+TCP" if ports else "PING",
    }


def scan() -> dict[str, Any]:
    started = time.time()
    subnets, own = local_subnets()
    arp = _arp_table()
    own_set = set(own)

    targets: list[str] = []
    for net in subnets:
        for ip in net.hosts():
            text = str(ip)
            if text not in own_set:
                targets.append(text)
    targets = targets[: MAX_ADDRESSES * max(1, len(subnets))]

    if targets:
        with ThreadPoolExecutor(max_workers=min(THREADS, len(targets))) as pool:
            probed = list(pool.map(lambda ip: _probe(ip, ip in arp), targets))
    else:
        probed = []

    hosts = [host for host in probed if host and not _ignored(host)]
    known = {host["ip"] for host in hosts}

    # Neighbours outside the probed range that the switch has still seen.
    for ip, mac in arp.items():
        if ip in known or ip in own_set:
            continue
        try:
            if not any(ipaddress.ip_address(ip) in net for net in subnets):
                continue
        except ValueError:
            continue
        extra = {"ip": ip, "mac": mac, "hostname": None, "rtt": None, "ports": [], "via": "ARP"}
        if not _ignored(extra):
            hosts.append(extra)

    for host in hosts:
        host["mac"] = host["mac"] or arp.get(host["ip"])
        if host["ports"]:  # only machines that are clearly on, to keep the scan quick
            host["hostname"] = _hostname(host["ip"])

    def sort_key(host: dict[str, Any]) -> int:
        try:
            return int(ipaddress.ip_address(host["ip"]))
        except ValueError:
            return 0

    hosts.sort(key=sort_key)
    return {
        "at": int(time.time() * 1000),
        "durationMs": int((time.time() - started) * 1000),
        "subnets": [str(net) for net in subnets],
        "hosts": hosts,
        "scanned": len(targets),
        "truncated": any(net.prefixlen < 24 for net in subnets),
    }


def empty() -> dict[str, Any]:
    return {"at": 0, "durationMs": 0, "subnets": [], "hosts": [], "scanned": 0, "truncated": False}


class Scanner:
    """Keeps the last result so the console can poll cheaply."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._result: dict[str, Any] | None = None
        self._at = 0.0

    def latest(self) -> dict[str, Any]:
        return self._result or empty()

    def refresh(self, ttl_ms: int = 15_000) -> dict[str, Any]:
        with self._lock:
            if self._result is not None and (time.time() * 1000 - self._at) < ttl_ms:
                return self._result
            result = scan()
            self._result = result
            self._at = result["at"]
            return result
