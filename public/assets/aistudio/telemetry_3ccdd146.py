"""Volatile in-memory state and developer telemetry metrics."""

import subprocess
from datetime import datetime, timezone
from typing import Any

import psutil

# Volatile RAM-only state (cleared via del + gc.collect() on /purge)
app_state: dict[str, Any] = {
    "ingested_files": [],
    "total_chunks": 0,
    "pii_blocked": 0,
    "file_hashes": {},
    "chat_history": [],
}

telemetry: dict[str, list[dict[str, Any]]] = {
    "vram": [],
    "firewall_logs": [],
}

injection_attempts: list[dict[str, Any]] = []


def utc_now() -> str:
    """Return an ISO-8601 UTC timestamp string."""
    return datetime.now(timezone.utc).isoformat()


def log_firewall(event_type: str, detail: str, severity: str = "INFO") -> None:
    """Append a security or ingestion event to the bounded firewall log."""
    telemetry["firewall_logs"].append(
        {
            "timestamp": utc_now(),
            "event": event_type,
            "severity": severity,
            "detail": detail,
        }
    )
    if len(telemetry["firewall_logs"]) > 200:
        telemetry["firewall_logs"] = telemetry["firewall_logs"][-200:]


def collect_memory_metrics() -> dict[str, Any]:
    """Collect RAM and optional GPU VRAM usage for the developer dashboard."""
    vm = psutil.virtual_memory()
    snapshot: dict[str, Any] = {
        "timestamp": utc_now(),
        "ram_used_mb": round(vm.used / (1024 * 1024), 2),
        "ram_total_mb": round(vm.total / (1024 * 1024), 2),
        "ram_percent": vm.percent,
        "gpu_vram_used_mb": None,
        "gpu_vram_total_mb": None,
    }
    try:
        proc = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=2,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            first_line = proc.stdout.strip().splitlines()[0]
            used_str, total_str = [p.strip() for p in first_line.split(",")[:2]]
            snapshot["gpu_vram_used_mb"] = float(used_str)
            snapshot["gpu_vram_total_mb"] = float(total_str)
    except Exception:
        pass
    return snapshot


def get_telemetry() -> dict[str, Any]:
    """Record a fresh memory snapshot and return all telemetry counters."""
    vram_snapshot = collect_memory_metrics()
    telemetry["vram"].append(vram_snapshot)
    if len(telemetry["vram"]) > 50:
        telemetry["vram"] = telemetry["vram"][-50:]

    return {
        "vram": telemetry["vram"],
        "latest_memory": vram_snapshot,
        "ingested_files": app_state["ingested_files"],
        "total_chunks": app_state["total_chunks"],
        "pii_blocked": app_state["pii_blocked"],
        "injection_attempts": injection_attempts,
        "firewall_logs": telemetry["firewall_logs"],
    }
