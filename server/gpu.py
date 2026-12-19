"""GPU inventory, vendor telemetry, tuning profiles and the benchmark log.

Nothing here is invented: adapters come from the OS (Win32_VideoController on
Windows), live numbers come from the vendor's own binary (`nvidia-smi`) when it
exists, and the profiles are recorded intent that the bench log is measured
against. Applying clock or power limits stays with the vendor tool — this module
only reads and records.
"""

from __future__ import annotations

import json
import platform
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

WINDOWS = platform.system() == "Windows"
STORE = Path(__file__).resolve().parent / "data" / "gpu.json"
MAX_RUNS = 20

PROFILES: list[dict[str, Any]] = [
    {
        "id": "stock",
        "label": "STOCK",
        "powerPct": 100,
        "clockPct": 100,
        "note": "VENDOR DEFAULTS. THE BASELINE EVERY RUN IS COMPARED AGAINST.",
    },
    {
        "id": "silent",
        "label": "SILENT",
        "powerPct": 70,
        "clockPct": 85,
        "note": "LOW POWER CAP, LOW FAN, LESS HEAT. FPS FOLLOWS THE CAP DOWN.",
    },
    {
        "id": "balanced",
        "label": "BALANCED",
        "powerPct": 85,
        "clockPct": 95,
        "note": "MOST OF THE FRAMES FOR A COOLER, QUIETER CARD.",
    },
    {
        "id": "max",
        "label": "MAX",
        "powerPct": 110,
        "clockPct": 105,
        "note": "RAISED LIMITS. WATCH TEMPS, ARTIFACTS AND STABILITY.",
    },
]

VENDOR_TOOLS: list[dict[str, Any]] = [
    {
        "vendor": "NVIDIA",
        "tool": "nvidia-smi",
        "about": "THE ONLY MAJOR VENDOR WITH A SCRIPTABLE TUNING CLI.",
        "levers": [
            ["nvidia-smi -pl <WATTS>", "SET THE BOARD POWER LIMIT (ROOT/ADMIN)"],
            ["nvidia-smi -lgc <MIN>,<MAX>", "LOCK THE SM CLOCK RANGE"],
            ["nvidia-smi -rgc", "RELEASE THE CLOCK LOCK"],
            ["nvidia-smi -q -d POWER,CLOCK,TEMPERATURE", "READ IT ALL BACK"],
        ],
    },
    {
        "vendor": "AMD",
        "tool": "AMD SOFTWARE: ADRENALIN",
        "about": "WINDOWS TUNING LIVES IN THE DRIVER PANEL; LINUX HAS ROCM-SMI.",
        "levers": [
            ["ADRENALIN > PERFORMANCE > TUNING", "POWER LIMIT, CLOCK OFFSET, FAN CURVE"],
            ["ADRENALIN > PERFORMANCE > OVERCLOCK VRAM", "MEMORY TIMING PROFILE"],
            ["rocm-smi --setperflevel high", "LINUX: PIN THE PERFORMANCE LEVEL"],
            ["rocm-smi --showtemp --showpower", "LINUX: READ TEMPS AND POWER"],
        ],
    },
    {
        "vendor": "INTEL",
        "tool": "INTEL ARC CONTROL",
        "about": "ARC EXPOSES A PERFORMANCE PAGE; LINUX READERS ARE INTEL_GPU_TOP.",
        "levers": [
            ["ARC CONTROL > PERFORMANCE", "POWER LIMIT AND FAN CURVE ON ARC"],
            ["intel_gpu_top -l", "LINUX: ENGINE UTILISATION AND FREQUENCY"],
            ["cat /sys/class/drm/card0/gt_cur_freq_mhz", "LINUX: CURRENT GPU CLOCK"],
        ],
    },
    {
        "vendor": "GENERIC",
        "tool": "OS + DRIVER PANEL",
        "about": "NO SCRIPTABLE TUNING. READINGS COME FROM THE DESKTOP OR THE BENCH.",
        "levers": [
            ["SETTINGS > DISPLAY > ADVANCED", "DRIVER AND ADAPTER DETAIL"],
            ["RUN THE BENCH BELOW", "BEFORE/AFTER NUMBERS WITHOUT VENDOR TOOLS"],
        ],
    },
]


def _run(cmd: list[str], timeout: float) -> str:
    try:
        done = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.SubprocessError):
        return ""
    return done.stdout if done.returncode == 0 else ""


def _vendor(name: str) -> str:
    upper = name.upper()
    for key in ("NVIDIA", "AMD", "RADEON", "INTEL", "APPLE"):
        if key in upper:
            return "AMD" if key == "RADEON" else key
    return "GENERIC"


def _windows_adapters() -> list[dict[str, Any]]:
    script = (
        "Get-CimInstance Win32_VideoController | "
        "Select-Object Name,DriverVersion,AdapterRAM,Status | ConvertTo-Json -Compress"
    )
    raw = _run(["powershell.exe", "-NoProfile", "-Command", script], 12).strip()
    if not raw:
        return []
    try:
        rows = json.loads(raw)
    except json.JSONDecodeError:
        return []
    if isinstance(rows, dict):
        rows = [rows]
    adapters: list[dict[str, Any]] = []
    for row in rows:
        name = str(row.get("Name") or "UNKNOWN ADAPTER")
        vram = int(row.get("AdapterRAM") or 0)
        adapters.append(
            {
                "name": name,
                "vendor": _vendor(name),
                "driver": str(row.get("DriverVersion") or "—"),
                "vramBytes": vram if vram > 0 else None,
                "status": str(row.get("Status") or "UNKNOWN").upper(),
                "source": "WIN32_VIDEOCONTROLLER",
            }
        )
    return adapters


def _posix_adapters() -> list[dict[str, Any]]:
    raw = _run(["lspci"], 4)
    adapters: list[dict[str, Any]] = []
    for line in raw.splitlines():
        if "VGA compatible controller" not in line and "3D controller" not in line:
            continue
        name = line.split(": ", 1)[-1].strip()
        adapters.append(
            {
                "name": name,
                "vendor": _vendor(name),
                "driver": "—",
                "vramBytes": None,
                "status": "OK",
                "source": "LSPCI",
            }
        )
    return adapters


def _nvidia_live() -> dict[str, Any] | None:
    if not shutil.which("nvidia-smi"):
        return None
    fields = (
        "name,driver_version,memory.total,memory.used,temperature.gpu,utilization.gpu,"
        "clocks.sm,clocks.mem,power.draw,power.limit,fan.speed"
    )
    raw = _run(
        ["nvidia-smi", f"--query-gpu={fields}", "--format=csv,noheader,nounits"],
        3,
    ).strip()
    if not raw:
        return None
    keys = ["name", "driver", "memTotalMb", "memUsedMb", "tempC", "utilPct", "smMhz", "memMhz", "powerW", "powerLimitW", "fanPct"]
    gpus: list[dict[str, Any]] = []
    for line in raw.splitlines():
        cols = [c.strip() for c in line.split(",")]
        if len(cols) < len(keys):
            continue
        row: dict[str, Any] = {}
        for key, value in zip(keys, cols):
            if key in ("name", "driver"):
                row[key] = value
                continue
            try:
                row[key] = float(value)
            except ValueError:
                row[key] = None
        gpus.append(row)
    return {"vendor": "NVIDIA", "source": "nvidia-smi", "gpus": gpus} if gpus else None


class Lab:
    def __init__(self, store: Path = STORE) -> None:
        self.store = store
        self.lock = threading.Lock()
        self._adapters: list[dict[str, Any]] = []
        self._adapters_at = 0.0
        self._adapters_ttl = 30.0
        self._adapters_busy = False
        self._live: dict[str, Any] | None = None
        self._live_at = 0.0
        self._live_ttl = 2.0
        self._live_busy = False
        state = self._load()
        self.active = str(state.get("active") or "stock")
        self.runs: list[dict[str, Any]] = list(state.get("runs") or [])
        # Warm the inventory off the request path: a slow CIM query must never
        # hold up /api/telemetry or the page.
        self._adapters_busy = True
        threading.Thread(target=self._refresh_adapters, daemon=True).start()

    # --- persistence -------------------------------------------------------
    def _load(self) -> dict[str, Any]:
        try:
            return json.loads(self.store.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}

    def _save(self) -> None:
        try:
            self.store.parent.mkdir(parents=True, exist_ok=True)
            self.store.write_text(
                json.dumps({"active": self.active, "runs": self.runs}, indent=2),
                encoding="utf-8",
            )
        except OSError:
            pass

    # --- reads -------------------------------------------------------------
    def _refresh_adapters(self) -> None:
        try:
            found = _windows_adapters() if WINDOWS else _posix_adapters()
            if found:
                self._adapters = found
            self._adapters_at = time.time()
        finally:
            self._adapters_busy = False

    def adapters(self) -> list[dict[str, Any]]:
        """Cached inventory, refreshed in the background. Never blocks."""
        if time.time() - self._adapters_at > self._adapters_ttl and not self._adapters_busy:
            self._adapters_busy = True
            threading.Thread(target=self._refresh_adapters, daemon=True).start()
        return self._adapters

    def _refresh_live(self) -> None:
        try:
            live = _nvidia_live()
            if live is not None:
                self._live = live
            self._live_at = time.time()
        finally:
            self._live_busy = False

    def live(self) -> dict[str, Any] | None:
        if not self._live and time.time() - self._live_at > self._live_ttl and not self._live_busy:
            self._live_busy = True
            threading.Thread(target=self._refresh_live, daemon=True).start()
        return self._live

    def snapshot(self, fresh: bool = False) -> dict[str, Any]:
        with self.lock:
            adapters = self.adapters()
            live = self.live()
            return {
                "at": int(time.time() * 1000),
                "adapters": adapters,
                "live": live,
                "profiles": PROFILES,
                "vendorTools": VENDOR_TOOLS,
                "active": self.active,
                "runs": list(self.runs),
            }

    # --- writes ------------------------------------------------------------
    def set_active(self, profile_id: str) -> dict[str, Any]:
        if profile_id not in {p["id"] for p in PROFILES}:
            raise ValueError(f"unknown profile: {profile_id}")
        with self.lock:
            self.active = profile_id
            self._save()
        return self.snapshot()

    def add_run(self, run: dict[str, Any]) -> dict[str, Any]:
        open_ids = {p["id"] for p in PROFILES}
        profile = str(run.get("profile") or self.active)
        record = {
            "id": f"run-{int(time.time() * 1000)}",
            "at": int(time.time() * 1000),
            "bench": str(run.get("bench") or "?").upper()[:16],
            "score": float(run.get("score") or 0),
            "ms": float(run.get("ms") or 0),
            "gpu": str(run.get("gpu") or "—")[:120],
            "profile": profile if profile in open_ids else "stock",
        }
        with self.lock:
            self.runs.insert(0, record)
            del self.runs[MAX_RUNS:]
            self._save()
        return self.snapshot()


lab = Lab()
