"""Central configuration for the CyberTechies Cognitive AI backend."""

import os

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434").rstrip("/")
LLM_MODEL = os.getenv("LLM_MODEL", "llama3.1:8b")
EMBED_MODEL = os.getenv("EMBED_MODEL", "nomic-embed-text")
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.1-8b-instant")
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()

CHROMA_PATH = os.getenv("CHROMA_PATH", "./local_chroma_db")
LOCAL_FILES_DIR = os.getenv("LOCAL_FILES_DIR", "./local_files")
COLLECTION_NAME = "cognitive_docs"

CHILD_CHUNK_SIZE = 100
PARENT_CHUNK_SIZE = 1000
CHUNK_OVERLAP = 20
TOP_K = 5
SIMILARITY_THRESHOLD = 0.25  # Anti-hallucination gate

BACKEND_HOST = "127.0.0.1"
BACKEND_PORT = 8000
