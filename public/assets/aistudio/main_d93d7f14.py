"""CyberTechies Cognitive AI — Modular FastAPI Entrypoint (5 APIs)."""

import os
import sys
from contextlib import asynccontextmanager
from typing import Any, Optional

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

_BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

import config  # noqa: E402
from chunker import create_parent_child_chunks, extract_text_from_bytes  # noqa: E402
from embeddings import get_ollama_embedding  # noqa: E402
from llm_client import call_groq_help  # noqa: E402
from pii_detector import init_nlp_model, mask_pii  # noqa: E402
from retriever import hybrid_retrieve_and_answer  # noqa: E402
from security import compute_sha256, verify_file_integrity, volatile_erasure  # noqa: E402
from telemetry import app_state, get_telemetry, injection_attempts, log_firewall, utc_now  # noqa: E402
from vector_store import get_chunk_count, sync_state_from_chroma, upsert_chunks  # noqa: E402


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize local directories, optional spaCy NER model, and ChromaDB state."""
    os.makedirs(config.CHROMA_PATH, exist_ok=True)
    os.makedirs(config.LOCAL_FILES_DIR, exist_ok=True)
    init_nlp_model()
    sync_state_from_chroma()
    yield


app = FastAPI(
    title="CyberTechies Cognitive AI Backend",
    description="Zero-Leakage Offline RAG Backend with PII Masking, SHA-256 Integrity, Hybrid Search, and Prompt Injection Shield.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1)
    file_filter: Optional[str] = None


class CommandRequest(BaseModel):
    command: str = Field(..., min_length=1)


class HelpChatRequest(BaseModel):
    question: str = Field(..., min_length=1)


async def _ingest_bytes(file_name: str, raw_bytes: bytes) -> dict[str, Any]:
    """Run SHA-256 verification, PII masking, chunking, embedding, and ChromaDB upsert."""
    safe_name = os.path.basename(file_name.strip())
    if not safe_name:
        raise HTTPException(status_code=400, detail="Valid file name is required.")

    file_hash = compute_sha256(raw_bytes)
    verify_file_integrity(safe_name, file_hash)

    raw_text = extract_text_from_bytes(safe_name, raw_bytes)
    if not raw_text.strip():
        raise HTTPException(status_code=400, detail="Uploaded document contains no extractable text.")

    masked_text, pii_count, pii_breakdown = mask_pii(raw_text)
    timestamp = utc_now()
    chunks = create_parent_child_chunks(masked_text, safe_name, file_hash, pii_count, timestamp)
    if not chunks:
        raise HTTPException(status_code=400, detail="No chunks generated from document.")

    embeddings = [await get_ollama_embedding(chunk["text"]) for chunk in chunks]

    os.makedirs(config.LOCAL_FILES_DIR, exist_ok=True)
    with open(os.path.join(config.LOCAL_FILES_DIR, safe_name), "wb") as f:
        f.write(raw_bytes)

    upsert_chunks(chunks, embeddings)
    if safe_name not in app_state["ingested_files"]:
        app_state["ingested_files"].append(safe_name)
    app_state["file_hashes"][safe_name] = file_hash

    log_firewall("INGESTED", f"{safe_name}: {len(chunks)} chunks, {pii_count} PII masked, sha256={file_hash[:12]}...")

    return {
        "status": "INGESTED",
        "file_name": safe_name,
        "chunks": len(chunks),
        "pii_masked": pii_count,
        "pii_breakdown": pii_breakdown,
        "hash": file_hash,
    }


# API 1: POST /api/ingest
@app.post("/api/ingest")
async def api_ingest(request: Request) -> dict[str, Any]:
    """Ingest an uploaded file (multipart/form-data) or JSON {filename, content}."""
    content_type = request.headers.get("content-type", "").lower()

    if "multipart/form-data" in content_type:
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "read"):
            raise HTTPException(status_code=400, detail="Missing 'file' field in multipart form.")
        raw_bytes = await upload.read()
        file_name = getattr(upload, "filename", None) or "uploaded.txt"
    else:
        try:
            body = await request.json()
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Expected multipart file or JSON body.") from exc
        file_name = body.get("filename") or body.get("file_name") or ""
        text_content = body.get("content", "")
        if not file_name or not isinstance(text_content, str):
            raise HTTPException(status_code=400, detail="JSON body must include 'filename' and 'content'.")
        raw_bytes = text_content.encode("utf-8")

    return await _ingest_bytes(file_name, raw_bytes)


# API 2: POST /api/chat
@app.post("/api/chat")
async def api_chat(payload: ChatRequest) -> dict[str, Any]:
    """Grounded RAG chat using Hybrid Search, Min-Heap Top-5, Gate 0.25, and Ollama."""
    return await hybrid_retrieve_and_answer(payload.question, payload.file_filter)


# API 3: POST /api/command
@app.post("/api/command")
async def api_command(payload: CommandRequest) -> dict[str, Any]:
    """Execute terminal system commands: /scan, /status, /purge, /clear, /help."""
    cmd = payload.command.strip().lower()

    if cmd == "/help":
        return {
            "command": "/help",
            "commands": {
                "/scan": "Verify SHA-256 integrity of ingested files and report PII/injection status.",
                "/status": "Show active models, ChromaDB chunk count, and firewall counters.",
                "/purge": "Volatile Erasure: delete in-memory chat history and run gc.collect().",
                "/clear": "Clear terminal output screen.",
                "/help": "Display available system commands.",
            },
        }

    if cmd == "/clear":
        return {"command": "/clear", "status": "CLEARED"}

    if cmd == "/status":
        ollama_online = False
        try:
            async with httpx.AsyncClient(timeout=3.0, trust_env=False) as client:
                r = await client.get(f"{config.OLLAMA_URL}/api/tags")
                ollama_online = r.status_code == 200
        except Exception:
            ollama_online = False

        return {
            "command": "/status",
            "ollama_online": ollama_online,
            "llm_model": config.LLM_MODEL,
            "embed_model": config.EMBED_MODEL,
            "similarity_threshold": config.SIMILARITY_THRESHOLD,
            "ingested_files": app_state["ingested_files"],
            "total_chunks": get_chunk_count(),
            "pii_blocked": app_state["pii_blocked"],
            "injection_attempts": len(injection_attempts),
            "chat_history_length": len(app_state.get("chat_history", [])),
        }

    if cmd == "/scan":
        verified: list[str] = []
        tampered: list[str] = []
        for fname, expected_hash in app_state["file_hashes"].items():
            disk_path = os.path.join(config.LOCAL_FILES_DIR, os.path.basename(fname))
            if not os.path.isfile(disk_path):
                continue
            with open(disk_path, "rb") as f:
                actual_hash = compute_sha256(f.read())
            if actual_hash == expected_hash:
                verified.append(fname)
            else:
                tampered.append(fname)
                log_firewall("SCAN_TAMPER", f"Hash mismatch detected for {fname}", "CRITICAL")

        if tampered:
            raise HTTPException(
                status_code=400,
                detail=f"Integrity Violation / TAMPER - File modified: {', '.join(tampered)}",
            )

        return {
            "command": "/scan",
            "integrity": "PASS",
            "verified_files": verified,
            "pii_blocked": app_state["pii_blocked"],
            "injection_attempts": len(injection_attempts),
        }

    if cmd == "/purge":
        result = volatile_erasure()
        return {"command": "/purge", **result}

    raise HTTPException(
        status_code=400,
        detail=f"Unknown command '{payload.command}'. Supported: /scan, /status, /purge, /clear, /help",
    )


# API 4: GET /api/telemetry
@app.get("/api/telemetry")
async def api_telemetry() -> dict[str, Any]:
    """Return live memory/VRAM metrics, chunk counts, PII counters, and firewall logs."""
    return get_telemetry()


# API 5: POST /api/help-chat
@app.post("/api/help-chat")
async def api_help_chat(payload: HelpChatRequest) -> dict[str, Any]:
    """Isolated UI Help Assistant via Groq API. Never accesses ChromaDB or local files."""
    reply = call_groq_help(payload.question)
    return {
        "answer": reply,
        "isolated": True,
        "model": config.GROQ_MODEL,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=config.BACKEND_HOST, port=config.BACKEND_PORT, reload=False)
