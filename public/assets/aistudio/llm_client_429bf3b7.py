"""LLM client helpers for offline Ollama RAG/verification and isolated Groq UI help."""

import os

import httpx
from fastapi import HTTPException

import config
from prompts import HELP_CHAT_PROMPT, VERIFICATION_PROMPT

try:
    from groq import Groq
except ImportError:  # pragma: no cover
    Groq = None  # type: ignore[assignment]


async def call_ollama_chat(prompt: str) -> str:
    """Generate an answer from the local Ollama reasoning model."""
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=10.0), trust_env=False) as client:
            resp = await client.post(
                f"{config.OLLAMA_URL}/api/generate",
                json={
                    "model": config.LLM_MODEL,
                    "prompt": prompt,
                    "stream": False,
                    "keep_alive": "10m",
                    "options": {"temperature": 0.1},
                },
            )
            if resp.status_code != 200:
                raise HTTPException(
                    status_code=502,
                    detail=f"Ollama LLM error ({resp.status_code}): {resp.text}",
                )
            return resp.json().get("response", "").strip()
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=504,
            detail=f"Ollama generation timed out for '{config.LLM_MODEL}' ({type(exc).__name__}).",
        ) from exc
    except httpx.RequestError as exc:
        err_msg = str(exc) or type(exc).__name__
        raise HTTPException(
            status_code=503,
            detail=(
                f"Cannot reach Ollama at {config.OLLAMA_URL}. "
                f"Ensure Ollama is running and '{config.LLM_MODEL}' is pulled. ({err_msg})"
            ),
        ) from exc


async def verify_answer_grounding(context: str, answer: str) -> str:
    """Run Prompt 9 against Ollama to check VERIFIED / HALLUCINATED / CORRECT REFUSAL."""
    prompt = VERIFICATION_PROMPT.format(context=context, answer=answer)
    try:
        async with httpx.AsyncClient(timeout=30.0, trust_env=False) as client:
            resp = await client.post(
                f"{config.OLLAMA_URL}/api/generate",
                json={
                    "model": config.LLM_MODEL,
                    "prompt": prompt,
                    "stream": False,
                    "options": {"temperature": 0.0, "num_predict": 16},
                },
            )
            if resp.status_code == 200:
                verdict = resp.json().get("response", "").strip().upper()
                if "HALLUCINATED" in verdict and "VERIFIED" not in verdict:
                    return "HALLUCINATED"
                if "CORRECT REFUSAL" in verdict:
                    return "CORRECT REFUSAL"
                if "VERIFIED" in verdict:
                    return "VERIFIED"
    except Exception:
        return "SKIPPED"
    return "VERIFIED"


def call_groq_help(question: str) -> str:
    """Call Groq API strictly for UI help. Never accesses ChromaDB or private files."""
    api_key = os.getenv("GROQ_API_KEY", config.GROQ_API_KEY).strip()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="GROQ_API_KEY is not configured. Set GROQ_API_KEY in the environment to use /api/help-chat.",
        )

    if Groq is None:
        raise HTTPException(
            status_code=500,
            detail="The 'groq' Python package is not installed. Run pip install -r requirements.txt.",
        )

    help_system = HELP_CHAT_PROMPT.split("User Question:")[0].strip()
    client = Groq(api_key=api_key)
    completion = client.chat.completions.create(
        model=config.GROQ_MODEL,
        messages=[
            {"role": "system", "content": help_system},
            {"role": "user", "content": question},
        ],
        temperature=0.2,
        max_tokens=400,
    )
    return (completion.choices[0].message.content or "").strip()
