"""PII & secret scanning and masking engine (Regex + optional spaCy NER)."""

import re
from typing import Any

from telemetry import app_state, log_firewall

try:
    import spacy
except ImportError:
    spacy = None  # type: ignore[assignment]

# Ordered so 16-digit CREDIT_CARD matches before 12-digit AADHAAR.
PII_PATTERNS: dict[str, str] = {
    "PHONE": r"\b(?:\+91|91)?[6-9]\d{9}\b",
    "EMAIL": r"\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b",
    "CREDIT_CARD": r"\b\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\b",
    "AADHAAR": r"\b\d{4}\s?\d{4}\s?\d{4}\b",
    "PAN": r"\b[A-Z]{5}[0-9]{4}[A-Z]{1}\b",
    "PASSWORD": r"(?i)\b(password|passwd|pwd)(\s*[:=]\s*)\S+",
    "API_KEY": r"(?i)\b(api[_-]?key|secret|token)(\s*[:=]\s*)[A-Za-z0-9_\-]{16,}",
}

_nlp_model: Any = None


def init_nlp_model() -> None:
    """Optionally load spaCy English NER model if installed locally."""
    global _nlp_model
    if spacy is not None:
        try:
            _nlp_model = spacy.load("en_core_web_sm")
        except Exception:
            _nlp_model = None


def mask_pii(text: str) -> tuple[str, int, dict[str, int]]:
    """Mask sensitive PII and secrets before text enters ChromaDB."""
    masked = text
    breakdown: dict[str, int] = {}
    total_found = 0

    for label, pattern in PII_PATTERNS.items():
        if label in ("PASSWORD", "API_KEY"):
            masked, count = re.subn(pattern, r"\1\2<REDACTED_SECRET>", masked)
        else:
            masked, count = re.subn(pattern, f"<MASKED_{label}>", masked)

        if count > 0:
            breakdown[label] = count
            total_found += count

    if _nlp_model is not None and masked.strip():
        doc = _nlp_model(masked)
        person_spans = [
            (ent.start_char, ent.end_char)
            for ent in doc.ents
            if ent.label_ == "PERSON" and "<MASKED_" not in ent.text and "<REDACTED_" not in ent.text
        ]
        if person_spans:
            for start, end in reversed(person_spans):
                masked = masked[:start] + "<MASKED_PERSON>" + masked[end:]
            breakdown["PERSON"] = len(person_spans)
            total_found += len(person_spans)

    if total_found > 0:
        app_state["pii_blocked"] += total_found
        log_firewall("PII_MASKED", f"Masked {total_found} items: {breakdown}", "WARN")

    return masked, total_found, breakdown
