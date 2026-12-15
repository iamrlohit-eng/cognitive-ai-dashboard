"""Text extraction and Parent-Child chunking (1000-token Parent / 100-token Child)."""

import io
from typing import Any

from pypdf import PdfReader

import config


def extract_text_from_bytes(file_name: str, raw_bytes: bytes) -> str:
    """Extract UTF-8 text from plain text or PDF files."""
    if file_name.lower().endswith(".pdf"):
        reader = PdfReader(io.BytesIO(raw_bytes))
        pages = [page.extract_text() or "" for page in reader.pages]
        return "\n".join(pages).strip()
    return raw_bytes.decode("utf-8", errors="replace")


def create_parent_child_chunks(
    text: str,
    file_name: str,
    file_hash: str,
    pii_found: int,
    timestamp: str,
) -> list[dict[str, Any]]:
    """Split text into 1000-token Parent blocks and overlapping 100-token Child chunks."""
    words = text.split()
    if not words:
        return []

    records: list[dict[str, Any]] = []
    step = max(1, config.CHILD_CHUNK_SIZE - config.CHUNK_OVERLAP)
    global_chunk_idx = 0

    for parent_idx, p_start in enumerate(range(0, len(words), config.PARENT_CHUNK_SIZE)):
        parent_words = words[p_start : p_start + config.PARENT_CHUNK_SIZE]
        parent_text = " ".join(parent_words)
        parent_id = f"{file_name}::parent_{parent_idx}"

        c_start = 0
        while c_start < len(parent_words):
            child_words = parent_words[c_start : c_start + config.CHILD_CHUNK_SIZE]
            child_text = " ".join(child_words)
            chunk_id = f"{file_name}::chunk_{global_chunk_idx}"
            records.append(
                {
                    "id": chunk_id,
                    "text": child_text,
                    "metadata": {
                        "file_name": file_name,
                        "parent_id": parent_id,
                        "parent_text": parent_text,
                        "chunk_index": global_chunk_idx,
                        "hash": file_hash,
                        "pii_found": pii_found,
                        "timestamp": timestamp,
                    },
                }
            )
            global_chunk_idx += 1
            if c_start + config.CHILD_CHUNK_SIZE >= len(parent_words):
                break
            c_start += step

    return records
