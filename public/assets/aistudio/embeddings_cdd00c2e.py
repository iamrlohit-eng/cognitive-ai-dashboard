"""Local vector embedding client via Ollama."""

import httpx
from fastapi import HTTPException

import config


async def get_ollama_embedding(text: str) -> list[float]:
    """Request a vector embedding from Ollama's local embeddings endpoint."""
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=10.0), trust_env=False) as client:
            resp = await client.post(
                f"{config.OLLAMA_URL}/api/embeddings",
                json={"model": config.EMBED_MODEL, "prompt": text, "keep_alive": "10m"},
            )
            if resp.status_code != 200:
                raise HTTPException(
                    status_code=502,
                    detail=f"Ollama embedding error ({resp.status_code}): {resp.text}",
                )
            embedding = resp.json().get("embedding")
            if not embedding:
                raise HTTPException(status_code=502, detail="Ollama returned an empty embedding vector.")
            return embedding
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=504,
            detail=f"Ollama embedding timed out for '{config.EMBED_MODEL}' ({type(exc).__name__}).",
        ) from exc
    except httpx.RequestError as exc:
        err_msg = str(exc) or type(exc).__name__
        raise HTTPException(
            status_code=503,
            detail=(
                f"Cannot reach Ollama at {config.OLLAMA_URL}. "
                f"Ensure Ollama is running and '{config.EMBED_MODEL}' is pulled. ({err_msg})"
            ),
        ) from exc
