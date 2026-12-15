"""Persistent ChromaDB vector store wrapper."""

import os
from typing import Any, Optional

import chromadb

import config
from telemetry import app_state

_chroma_client: Optional[chromadb.PersistentClient] = None
_active_path: Optional[str] = None


def reset_chroma_client() -> None:
    """Reset cached ChromaDB client handle (useful when CHROMA_PATH changes or in tests)."""
    global _chroma_client, _active_path
    _chroma_client = None
    _active_path = None


def get_chroma_collection():
    """Return (and lazily initialize) the persistent ChromaDB collection."""
    global _chroma_client, _active_path
    os.makedirs(config.CHROMA_PATH, exist_ok=True)
    if _chroma_client is None or _active_path != config.CHROMA_PATH:
        _chroma_client = chromadb.PersistentClient(path=config.CHROMA_PATH)
        _active_path = config.CHROMA_PATH
    return _chroma_client.get_or_create_collection(
        name=config.COLLECTION_NAME,
        metadata={"hnsw:space": "cosine"},
    )


def sync_state_from_chroma() -> None:
    """Populate in-memory file index and chunk count from persisted ChromaDB records."""
    collection = get_chroma_collection()
    count = collection.count()
    app_state["total_chunks"] = count
    if count == 0:
        return

    existing = collection.get(include=["metadatas"])
    metadatas = existing.get("metadatas") or []
    seen_files: dict[str, str] = {}
    for meta in metadatas:
        if not meta:
            continue
        fname = meta.get("file_name")
        fhash = meta.get("hash")
        if fname and fhash:
            seen_files[fname] = fhash

    app_state["file_hashes"].update(seen_files)
    app_state["ingested_files"] = sorted(set(app_state["ingested_files"]) | set(seen_files))


def upsert_chunks(chunks: list[dict[str, Any]], embeddings: list[list[float]]) -> int:
    """Persist masked child chunks, embeddings, and parent metadata into ChromaDB."""
    collection = get_chroma_collection()
    collection.upsert(
        ids=[c["id"] for c in chunks],
        documents=[c["text"] for c in chunks],
        embeddings=embeddings,
        metadatas=[c["metadata"] for c in chunks],
    )
    total = collection.count()
    app_state["total_chunks"] = total
    return total


def get_stored_chunks(where_clause: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Fetch stored documents and metadata, optionally filtered by file_name."""
    return get_chroma_collection().get(where=where_clause, include=["documents", "metadatas"])


def query_vector_scores(
    query_vector: list[float],
    n_results: int,
    where_clause: Optional[dict[str, Any]] = None,
) -> dict[str, float]:
    """Query ChromaDB and convert cosine distance into similarity in [0.0, 1.0]."""
    vector_res = get_chroma_collection().query(
        query_embeddings=[query_vector],
        n_results=n_results,
        where=where_clause,
        include=["distances"],
    )
    vec_ids = (vector_res.get("ids") or [[]])[0]
    vec_dists = (vector_res.get("distances") or [[]])[0]
    return {
        cid: max(0.0, min(1.0, 1.0 - float(dist)))
        for cid, dist in zip(vec_ids, vec_dists)
    }


def get_chunk_count() -> int:
    """Return total stored child chunks in ChromaDB."""
    return get_chroma_collection().count()
