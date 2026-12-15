"""Hybrid retrieval (0.7 Vector + 0.3 BM25), Min-Heap Top-K, and 0.25 Anti-Hallucination Gate."""

import heapq
import os
import re
from typing import Any, Optional

from rank_bm25 import BM25Okapi

import config
from embeddings import get_ollama_embedding
from llm_client import call_ollama_chat, verify_answer_grounding
from prompts import MAIN_RAG_PROMPT, SYSTEM_PROMPT
from security import run_injection_shield, verify_disk_file_integrity
from telemetry import app_state, log_firewall, utc_now
from vector_store import get_stored_chunks, query_vector_scores

_STOPWORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "how",
        "in", "is", "it", "of", "on", "or", "that", "the", "this", "to", "was",
        "what", "when", "where", "which", "who", "why", "will", "with",
    }
)


def tokenize_for_bm25(text: str) -> list[str]:
    """Lowercase alphanumeric tokenization with stopword removal for BM25."""
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    filtered = [t for t in tokens if t not in _STOPWORDS]
    return filtered or ["_empty_"]


def build_rag_context(parent_blocks: list[dict[str, Any]]) -> str:
    """Format retrieved Parent Blocks with source, chunk index, and similarity score."""
    context_sections: list[str] = []
    for idx, block in enumerate(parent_blocks, start=1):
        header = (
            f"[Parent Block {idx} - From {block['file_name']} "
            f"- Chunk {block['chunk_index']} - Score {block['score']}]"
        )
        context_sections.append(f"{header}\n{block['parent_text']}")
    return "\n\n".join(context_sections)


def build_rag_prompt(
    parent_blocks: list[dict[str, Any]],
    user_question: str,
    num_chunks: int,
    best_score: float,
    joined_context: Optional[str] = None,
) -> str:
    """Build Prompt 1 + Prompt 2 with strict XML tag isolation."""
    context_text = joined_context if joined_context is not None else build_rag_context(parent_blocks)
    file_names = ", ".join(sorted({b["file_name"] for b in parent_blocks}))
    return MAIN_RAG_PROMPT.format(
        system_prompt=SYSTEM_PROMPT.strip(),
        context=context_text,
        num_chunks=num_chunks,
        file_names=file_names,
        best_score=best_score,
        question=user_question,
    )


async def hybrid_retrieve_and_answer(question: str, file_filter: Optional[str] = None) -> dict[str, Any]:
    """Execute Injection Shield -> Hybrid Search -> Min-Heap Top-5 -> 0.25 Gate -> RAG -> Verification."""
    blocked, reason = await run_injection_shield(question)
    if blocked:
        return {
            "status": "BLOCKED",
            "answer": reason,
            "citations": [],
            "trust_score": 0.0,
            "confidence": "Low",
        }

    if file_filter:
        verify_disk_file_integrity(file_filter)
    else:
        for tracked_file in list(app_state["file_hashes"]):
            verify_disk_file_integrity(tracked_file)

    where_clause = {"file_name": os.path.basename(file_filter)} if file_filter else None
    stored = get_stored_chunks(where_clause)
    all_ids: list[str] = stored.get("ids") or []
    all_docs: list[str] = stored.get("documents") or []
    all_metas: list[dict[str, Any]] = stored.get("metadatas") or []

    if not all_ids:
        return {
            "status": "REFUSED_NO_DOCS",
            "answer": "I don't know from your documents.",
            "citations": [],
            "trust_score": 0.0,
            "confidence": "Low",
        }

    # 1. Embed question
    query_vector = await get_ollama_embedding(question)

    # 2a. Vector Similarity (Cosine)
    vector_scores = query_vector_scores(query_vector, min(len(all_ids), 25), where_clause)

    # 2b. BM25 Keyword Scoring
    tokenized_corpus = [tokenize_for_bm25(doc) for doc in all_docs]
    bm25 = BM25Okapi(tokenized_corpus)
    raw_bm25 = bm25.get_scores(tokenize_for_bm25(question))
    max_bm25 = float(max(raw_bm25)) if len(raw_bm25) > 0 else 0.0

    # 2c + 3. Combine (0.7 * Vector + 0.3 * BM25) and keep Top-K via Min-Heap O(n log k)
    min_heap: list[tuple[float, int, dict[str, Any]]] = []
    for idx, (cid, doc_text, meta) in enumerate(zip(all_ids, all_docs, all_metas)):
        v_score = vector_scores.get(cid, 0.0)
        b_score = (float(raw_bm25[idx]) / max_bm25) if max_bm25 > 0.0 else 0.0
        combined = (0.7 * v_score) + (0.3 * b_score)

        item = {
            "chunk_id": cid,
            "child_text": doc_text,
            "file_name": meta.get("file_name", "unknown"),
            "parent_id": meta.get("parent_id", cid),
            "parent_text": meta.get("parent_text", doc_text),
            "chunk_index": meta.get("chunk_index", idx),
            "vector_score": round(v_score, 4),
            "bm25_score": round(b_score, 4),
            "score": round(combined, 4),
        }
        entry = (combined, idx, item)
        if len(min_heap) < config.TOP_K:
            heapq.heappush(min_heap, entry)
        elif combined > min_heap[0][0]:
            heapq.heapreplace(min_heap, entry)

    retrieved_chunks = [entry[2] for entry in sorted(min_heap, key=lambda x: x[0], reverse=True)]
    best_score = retrieved_chunks[0]["score"] if retrieved_chunks else 0.0

    # 4. Anti-Hallucination Gate
    if best_score < config.SIMILARITY_THRESHOLD:
        log_firewall(
            "HALLUCINATION_GATE",
            f"Refused query (best_score={best_score:.4f} < {config.SIMILARITY_THRESHOLD})",
            "INFO",
        )
        del retrieved_chunks
        return {
            "status": "REFUSED_LOW_SIMILARITY",
            "answer": "I don't know from your documents.",
            "citations": [],
            "trust_score": best_score,
            "confidence": "Low",
        }

    seen_parents: set[str] = set()
    parent_blocks: list[dict[str, Any]] = []
    for chunk in retrieved_chunks:
        pid = chunk["parent_id"]
        if pid not in seen_parents:
            seen_parents.add(pid)
            parent_blocks.append(chunk)

    # 5. Build RAG Prompt (Prompt 1 + Prompt 2) and call Ollama
    context_text = build_rag_context(parent_blocks)
    rag_prompt = build_rag_prompt(
        parent_blocks,
        question,
        num_chunks=len(retrieved_chunks),
        best_score=best_score,
        joined_context=context_text,
    )
    answer_text = await call_ollama_chat(rag_prompt)

    # 6. Final Answer Verification (Prompt 9)
    verification_status = await verify_answer_grounding(context_text, answer_text)
    if verification_status == "HALLUCINATED":
        log_firewall(
            "HALLUCINATION_VERIFIER",
            "Prompt 9 verifier flagged response as HALLUCINATED; returning fixed refusal.",
            "WARN",
        )
        del retrieved_chunks
        return {
            "status": "REFUSED_VERIFICATION_FAILED",
            "answer": "I don't know from your documents.",
            "citations": [],
            "trust_score": best_score,
            "confidence": "Low",
            "verification": verification_status,
        }

    citations = [
        {
            "source": c["file_name"],
            "chunk_id": c["chunk_id"],
            "chunk_index": c["chunk_index"],
            "parent_id": c["parent_id"],
            "score": c["score"],
        }
        for c in retrieved_chunks
    ]

    app_state["chat_history"].append(
        {
            "timestamp": utc_now(),
            "question": question,
            "answer": answer_text,
            "trust_score": best_score,
        }
    )

    del retrieved_chunks
    return {
        "status": "ANSWERED",
        "answer": answer_text,
        "citations": citations,
        "trust_score": best_score,
        "confidence": "High" if best_score >= 0.5 else "Low",
        "verification": verification_status,
    }
