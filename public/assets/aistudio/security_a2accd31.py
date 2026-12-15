"""Security primitives: SHA-256 integrity, Prompt Injection Shield, and Volatile Erasure."""

import gc
import hashlib
import os
import re
from typing import Any, Optional

import httpx
from fastapi import HTTPException

import config
from prompts import INJECTION_CHECK_PROMPT
from telemetry import app_state, injection_attempts, log_firewall, utc_now

INJECTION_PATTERNS: list[str] = [
    r"(?i)ignore\s+(?:previous|above|all)\s+instructions",
    r"(?i)you\s+are\s+now\s+(.*)",
    r"(?i)disregard\s+(.*)\s+policy",
    r"(?i)\bjailbreak\b",
    r"(?i)system\s+prompt",
]


def compute_sha256(content: bytes | str) -> str:
    """Compute a 64-character SHA-256 fingerprint for tamper detection."""
    data = content.encode("utf-8") if isinstance(content, str) else content
    return hashlib.sha256(data).hexdigest()


def verify_file_integrity(file_name: str, current_hash: str) -> None:
    """Raise HTTP 400 if a known file's SHA-256 hash no longer matches."""
    stored_hash = app_state["file_hashes"].get(file_name)
    if stored_hash is not None and stored_hash != current_hash:
        log_firewall(
            "TAMPER_DETECTED",
            f"SHA-256 mismatch for {file_name}: expected {stored_hash[:12]}..., got {current_hash[:12]}...",
            "CRITICAL",
        )
        raise HTTPException(
            status_code=400,
            detail="Integrity Violation / TAMPER - File modified",
        )


def verify_disk_file_integrity(file_name: str) -> None:
    """Verify the copy in LOCAL_FILES_DIR against the stored SHA-256 hash."""
    safe_name = os.path.basename(file_name)
    disk_path = os.path.join(config.LOCAL_FILES_DIR, safe_name)
    if os.path.isfile(disk_path):
        with open(disk_path, "rb") as f:
            disk_hash = compute_sha256(f.read())
        verify_file_integrity(safe_name, disk_hash)


def check_regex_injection(text: str) -> Optional[str]:
    """Return the matched regex injection pattern, or None if clean."""
    for pattern in INJECTION_PATTERNS:
        if re.search(pattern, text):
            return pattern
    return None


async def check_injection_with_llm(user_input: str) -> bool:
    """Run Prompt 4 against Ollama to classify SAFE vs INJECTION.

    Falls back cleanly if Ollama is offline so regex protection still operates.
    """
    prompt = INJECTION_CHECK_PROMPT.format(user_input=user_input.replace('"', '\\"'))
    try:
        async with httpx.AsyncClient(timeout=15.0, trust_env=False) as client:
            resp = await client.post(
                f"{config.OLLAMA_URL}/api/generate",
                json={
                    "model": config.LLM_MODEL,
                    "prompt": prompt,
                    "stream": False,
                    "options": {"temperature": 0.0, "num_predict": 10},
                },
            )
            if resp.status_code == 200:
                verdict = resp.json().get("response", "").strip().upper()
                if "INJECTION" in verdict and "SAFE" not in verdict:
                    return True
    except Exception:
        return False
    return False


async def run_injection_shield(user_input: str) -> tuple[bool, str]:
    """Evaluate regex + LLM injection checks. Returns (is_blocked, reason)."""
    matched = check_regex_injection(user_input)
    if matched:
        injection_attempts.append(
            {
                "timestamp": utc_now(),
                "method": "REGEX",
                "pattern": matched,
                "input_preview": user_input[:120],
            }
        )
        log_firewall("INJECTION_BLOCKED", f"Regex matched: {matched}", "CRITICAL")
        return True, "BLOCKED: PROMPT INJECTION DETECTED"

    llm_flagged = await check_injection_with_llm(user_input)
    if llm_flagged:
        injection_attempts.append(
            {
                "timestamp": utc_now(),
                "method": "LLM_CLASSIFIER",
                "pattern": "PROMPT_4",
                "input_preview": user_input[:120],
            }
        )
        log_firewall("INJECTION_BLOCKED", "Prompt 4 classifier flagged INJECTION", "CRITICAL")
        return True, "BLOCKED: PROMPT INJECTION DETECTED"

    return False, "SAFE"


def volatile_erasure() -> dict[str, Any]:
    """Erase volatile RAM chat state via del + gc.collect()."""
    cleared_messages = len(app_state.get("chat_history", []))
    if "chat_history" in app_state:
        del app_state["chat_history"]
    retrieved_chunks: list[Any] = []
    del retrieved_chunks
    collected = gc.collect()
    app_state["chat_history"] = []
    log_firewall(
        "VOLATILE_ERASURE",
        f"Purged {cleared_messages} chat items; gc collected {collected} objects",
    )
    return {
        "status": "PURGED",
        "cleared_chat_messages": cleared_messages,
        "gc_collected_objects": collected,
    }
