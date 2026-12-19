"""The NET TEST bench: bounded, allowlisted network tools, no shell.

Built-in equivalents of the usual suspects — `ping`, `traceroute`, `dig`,
`nmap -sT`, `curl -I` — running on the API host. Every target is validated
before use and passed as an argv list to `subprocess` (never a shell string), so
a target can never turn into a flag or a command. Only these five tools exist.
"""

from __future__ import annotations

import platform
import re
import socket
import subprocess
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Any

WINDOWS = platform.system() == "Windows"

TOOLS: list[dict[str, str]] = [
    {
        "id": "ping",
        "name": "PING",
        "cmd": "ping",
        "about": "FOUR ICMP ECHOES AT ONE PER SECOND",
        "arg": "HOST",
    },
    {
        "id": "trace",
        "name": "TRACEROUTE",
        "cmd": "tracert",
        "about": "HOP BY HOP PATH, TWELVE HOPS, NO REVERSE DNS",
        "arg": "HOST",
    },
    {
        "id": "dns",
        "name": "DNS LOOKUP",
        "cmd": "dig / nslookup",
        "about": "FORWARD A/AAAA AND REVERSE PTR RECORDS",
        "arg": "HOST",
    },
    {
        "id": "scan",
        "name": "PORT SCAN",
        "cmd": "nmap -sT",
        "about": "TCP CONNECT ON SIXTEEN COMMON PORTS",
        "arg": "HOST",
    },
    {
        "id": "http",
        "name": "HTTP HEADER",
        "cmd": "curl -I",
        "about": "STATUS LINE AND RESPONSE HEADERS",
        "arg": "URL",
    },
]

HOST_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,252}$")
URL_RE = re.compile(r"^https?://[A-Za-z0-9][A-Za-z0-9._:/?&=%#-]{0,250}$")

PORTS: list[tuple[int, str]] = [
    (21, "ftp"),
    (22, "ssh"),
    (23, "telnet"),
    (25, "smtp"),
    (53, "domain"),
    (80, "http"),
    (110, "pop3"),
    (143, "imap"),
    (443, "https"),
    (445, "smb"),
    (3306, "mysql"),
    (3389, "rdp"),
    (5432, "postgres"),
    (6379, "redis"),
    (8080, "http-alt"),
    (8443, "https-alt"),
]

MAX_OUTPUT = 8000


class ToolError(ValueError):
    """Bad tool id or target."""


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bytes):
        return value.decode("utf-8", "replace")
    return str(value)


def _run(cmd: list[str], timeout: float) -> tuple[str, int]:
    try:
        done = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except FileNotFoundError:
        return f"{cmd[0]}: NOT INSTALLED ON THIS HOST", 127
    except subprocess.TimeoutExpired as exc:
        partial = _text(exc.stdout) + _text(exc.stderr)
        tail = f"[timed out after {timeout:g}s]"
        return (partial.rstrip() + "\n" + tail) if partial.strip() else tail, 124
    except (OSError, subprocess.SubprocessError) as exc:
        return f"{cmd[0]}: {exc}", 1
    body = (done.stdout or "") + (done.stderr or "")
    return body.rstrip() or "(no output)", done.returncode


def _ping(target: str) -> tuple[str, int]:
    if WINDOWS:
        return _run(["ping", "-n", "4", "-w", "1000", target], 12)
    return _run(["ping", "-c", "4", "-W", "2", target], 12)


def _trace(target: str) -> tuple[str, int]:
    if WINDOWS:
        return _run(["tracert", "-d", "-h", "12", "-w", "400", target], 25)
    return _run(["traceroute", "-n", "-m", "12", "-w", "2", target], 25)


def _dns(target: str) -> tuple[str, int]:
    lines: list[str] = [f";; {target} @ this host"]
    addrs: list[str] = []
    try:
        for info in socket.getaddrinfo(target, None):
            addr = info[4][0]
            if addr not in addrs:
                addrs.append(addr)
        for addr in addrs:
            kind = "AAAA" if ":" in addr else "A"
            lines.append(f"{kind:<7} {target} -> {addr}")
    except OSError as exc:
        lines.append(f"A       {target}: {exc}")
    for addr in addrs:
        try:
            name = socket.gethostbyaddr(addr)[0]
            lines.append(f"PTR     {addr} -> {name}")
        except OSError:
            lines.append(f"PTR     {addr} -> (no reverse)")
    if not addrs:
        return "\n".join(lines), 1
    lines.append(f";; {len(addrs)} address(es)")
    return "\n".join(lines), 0


def _probe(host: str, port: int) -> bool:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(0.35)
    try:
        return sock.connect_ex((host, port)) == 0
    except OSError:
        return False
    finally:
        sock.close()


def _scan(target: str) -> tuple[str, int]:
    try:
        host = socket.gethostbyname(target)
    except OSError as exc:
        return f"scanof {target}: {exc}", 1
    lines = [f"scan report for {target} ({host})", ""]
    with ThreadPoolExecutor(max_workers=16) as pool:
        results = list(pool.map(lambda p: _probe(host, p), [p for p, _ in PORTS]))
    open_ports = 0
    for (port, service), is_open in zip(PORTS, results):
        if is_open:
            open_ports += 1
        lines.append(f"{port:>5}/tcp  {'open  ' if is_open else 'closed'}  {service}")
    lines += ["", f"{open_ports} of {len(PORTS)} ports open"]
    return "\n".join(lines), 0


def _reply(status: int, reason: str, headers: list[tuple[str, str]]) -> tuple[str, int]:
    lines = [f"HTTP {status} {reason}"]
    lines += [f"{key}: {value}" for key, value in headers]
    return "\n".join(lines), 0


def _fetch(url: str, method: str) -> tuple[int, str, list[tuple[str, str]]]:
    request = urllib.request.Request(
        url,
        method=method,
        headers={"User-Agent": "netwatch-net-test/1.0"},
    )
    with urllib.request.urlopen(request, timeout=8) as response:
        return response.status, response.reason, list(response.headers.items())


def _http(target: str) -> tuple[str, int]:
    try:
        try:
            return _reply(*_fetch(target, "HEAD"))
        except urllib.error.HTTPError as exc:
            # Plenty of servers (FastAPI among them) refuse HEAD; ask with GET and
            # keep only the status line and headers.
            if exc.code in (405, 501):
                return _reply(*_fetch(target, "GET"))
            return _reply(exc.code, exc.reason, list((exc.headers or {}).items()))
    except urllib.error.HTTPError as exc:
        return _reply(exc.code, exc.reason, list((exc.headers or {}).items()))
    except (urllib.error.URLError, OSError, ValueError) as exc:
        return f"{target}: {exc}", 1


RUNNERS = {
    "ping": _ping,
    "trace": _trace,
    "dns": _dns,
    "scan": _scan,
    "http": _http,
}


def run(tool: str, target: str) -> dict[str, Any]:
    runner = RUNNERS.get(tool)
    if runner is None:
        raise ToolError(f"unknown tool: {tool}")
    target = target.strip()
    if not target:
        raise ToolError("target is required")
    pattern = URL_RE if tool == "http" else HOST_RE
    if not pattern.match(target):
        raise ToolError("target must be a plain host name, IP or http(s) URL")
    started = int(time.time() * 1000)
    output, code = runner(target)
    return {
        "tool": tool,
        "target": target,
        "started": started,
        "durationMs": int(time.time() * 1000) - started,
        "exitCode": code,
        "ok": code == 0,
        "output": output[:MAX_OUTPUT],
    }
