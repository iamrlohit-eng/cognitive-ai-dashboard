# Cognitive AI Dashboard

A private, grounded, zero-retention cybersecurity AI workspace with client-side PDF text extraction, automatic PII/secret scrubbing, document-scoped RAG chat, interactive terminal controls, voice dictation with a reactive WebGL orb, a Developer Mode telemetry hub, and an isolated Groq-powered Help Assistant.

---

## Key Features

- **4-Stage Application Flow**
  1. **Title Curtain (`TitlePage`)**: Cover stage with GSAP ScrollTrigger curtain reveal (`CinematicFooter`) and backend status indicator.
  2. **Overview (`LandingPage`)**: Interactive overview of the 4 core safeguards, workspace zones, 3D visuals (`RobotHero`, `AsteroidBeltPlanet`, `ContainerScroll`), and session launch CTA.
  3. **4-Step Security Gate (`LoginGate`)**: Requires completing all 4 verification checkboxes (Authentication, Terms of Service, Privacy Policy, and Volatile Erasure acknowledgment) before unlocking the workspace.
  4. **3-Column Cybersecurity Workspace + Bottom Terminal**:
     - **Left (`FileExplorer`)**: Multi-file upload, search filter, risk badges (`[CLEARED]`, `[PII RISK]`, `[SECRETS]`), truncated SHA-256 hash, extraction metadata (`Pages: X | Chunks: Y | Status: EXTRACTED`), and parse error alerts (`PDF Parse Error - Upload .txt version`).
     - **Center (`Editor` & Shell)**: Line-numbered **Scrubbed vs. Raw** inspector highlighting `<REDACTED_*>` and `<MASKED_*>` lines, **Download as .txt** export, SHA-256/PII/Secret/Pages/Chunks summary bar, and live Shell controls (`Run / Scan`, `Purge`, `Status`).
     - **Right (`ChatPanel`)**:
       - **Main Chat**: Document-grounded Q&A with `[Source: filename, Chunk ID]` citations, Confidence, Trust Score, and a `0.25` similarity anti-hallucination gate (`"I don't know from your documents."`).
       - **Help Chat (`HelpChat`)**: Isolated workflow assistant powered by Groq (`openai/gpt-oss-120b`) with zero access to uploaded host files and built-in offline fallback.
       - **Voice Orb (`VoicePoweredOrb`)**: Live microphone dictation (`SpeechRecognition` / `webkitSpeechRecognition`) paired with an OGL WebGL reactive audio orb.
     - **Bottom (`Terminal`)**: Command console supporting `/scan`, `/status`, `/purge`, `/clear`, and `/help` with Up/Down command history.
     - **Developer Mode (`Dashboard`)**: Full-screen telemetry hub polling `/api/telemetry` every 2 seconds with engine status, corpus size, firewall block counters, memory/CPU metrics, and live `FIREWALL LOGS` table.
- **Floating Companion (`CompanionChatbot`)**: Persistent assistant widget across all stages supporting both **Help Chat** (`/api/help-chat`) and **Document RAG** (`/api/chat`).

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React
- **3D / Motion / WebGL**: Three.js, `@react-three/fiber`, `@react-three/drei`, `ogl`, `gsap`, `motion`
- **PDF Parsing**: PDF.js (`3.11.174` via CDN in `index.html`)
- **Backend**: Node.js 22 + Express 4 (`server.ts`) serving Vite middleware in development and `dist/` in production on port `3000`
- **Help Chat LLM**: Groq Chat Completions API (`openai/gpt-oss-120b`)

---

## Project Structure

```text
├── index.html                        # HTML entry + PDF.js CDN & worker config
├── server.ts                         # Express server, API routes, volatile in-memory state, Vite middleware
├── package.json                      # Scripts (dev, start, build, lint) and dependencies
├── vite.config.ts                    # Vite config (Tailwind, React, host/port/allowedHosts)
├── .env.example                      # GROQ_API_KEY, GROQ_MODEL, GEMINI_API_KEY
├── components/ui/                    # Visual & UI primitives
│   ├── asteroid-belt-planet.tsx
│   ├── button.tsx
│   ├── companion-robot.tsx
│   ├── container-scroll-animation.tsx
│   ├── motion-footer.tsx
│   ├── robot-hero.tsx
│   └── voice-powered-orb.tsx
├── lib/utils.ts                      # Classname merge helper (cn)
└── src/
    ├── App.tsx                       # Stage router, upload/command orchestration, workspace shell
    ├── types.ts                      # TypeScript interfaces (HostFile, ChatMessage, TelemetryData, etc.)
    ├── index.css                     # Tailwind v4 theme tokens & utility classes
    ├── services/api.ts               # API client (/api/*) + offline browser fallback simulation
    ├── utils/
    │   ├── badges.ts                 # Badge classification, local PII/secret scanner, SHA-256 helper
    │   ├── fileExtractor.ts          # PDF.js page-by-page extraction & file type validation
    │   └── formatter.ts              # Timestamps, MB formatting, source citation formatting
    └── components/
        ├── TitlePage.tsx
        ├── LandingPage.tsx
        ├── LoginGate.tsx
        ├── FileExplorer.tsx
        ├── Editor.tsx
        ├── ChatPanel.tsx
        ├── HelpChat.tsx
        ├── Terminal.tsx
        ├── Dashboard.tsx
        └── CompanionChatbot.tsx
```

---

## Environment Variables

Configure via `.env` or AI Studio Secrets (see `.env.example`):

| Variable | Required | Description |
| :--- | :--- | :--- |
| `GROQ_API_KEY` | Optional (for live Help Chat) | Groq API key (`gsk_...`). If unset, Help Chat falls back to built-in offline guidance. |
| `GROQ_MODEL` | Optional | Optional model env variable (Help Chatbot uses `openai/gpt-oss-120b`). |
| `PORT` | Optional | Server port (defaults to `3000`). |

---

## Running Locally

```bash
# Install dependencies
npm install

# Run development server (Express + Vite middleware on port 3000)
npm run dev

# Type-check
npm run lint

# Build frontend bundle into dist/
npm run build

# Run production server (serves dist/ + /api/* on port 3000)
NODE_ENV=production npm start
```

---

## Implementation Details

### 1. File Extraction & Validation (`src/utils/fileExtractor.ts`)
- **`extractTextFromFile(file)`**:
  - **PDF (`.pdf`)**: Reads `file.arrayBuffer()` (never `file.text()`), loads the document with `pdfjsLib.getDocument({ data: arrayBuffer })`, iterates through pages `1..pdf.numPages`, extracts `textContent.items` preserving `hasEOL` line breaks, normalizes whitespace, and logs `PDF Extracted: <pages> pages, <chars> characters`.
  - **Scanned/Binary Guard**: Rejects empty output or text containing raw PDF markers (`%PDF-1.7`, `%PDF-`, `\b\d+\s+\d+\s+obj\b`, `endobj`, `/FlateDecode`) with `"PDF extraction failed. This PDF is scanned image, please upload .txt version."`.
  - **Supported Text Extensions**: `.txt`, `.md`, `.json`, `.csv`, `.log`, `.py`, `.js`, `.ts`, `.tsx`, `.jsx`, `.yaml`, `.yml`, `.sql`, `.sh`, `.html`, `.css`, `.xml`, `.env` are read with `file.text()` and validated against raw PDF markers.
  - **Unsupported Extensions** (e.g., `.docx`): Rejected with `"Unsupported file type. Please upload .pdf or .txt"`.

### 2. PII & Secret Scrubbing (`server.ts` & `src/utils/badges.ts`)
- **Secrets (`[SECRETS]`)**:
  - `password` / `passwd` / `pwd` assignments → `<REDACTED_SECRET>`
  - `api_key` / `secret` / `token` / `access_key` assignments → `<REDACTED_SECRET>`
  - Token prefixes (`sk-`, `ghp_`, `gsk_`, `AIza`, `xox*`) → `<REDACTED_TOKEN>`
  - PEM private key blocks → `<REDACTED_PRIVATE_KEY>`
- **PII (`[PII RISK]`)**:
  - 16-digit Credit Card numbers → `<MASKED_CREDIT_CARD>`
  - 12-digit Aadhaar numbers → `<MASKED_AADHAAR>`
  - Email addresses → `<MASKED_EMAIL>`
  - 10-digit Indian mobile numbers (`+91` / `91` / `[6-9]xxxxxxxxx`) → `<MASKED_PHONE>`
  - PAN numbers (`[A-Z]{5}[0-9]{4}[A-Z]`) → `<MASKED_PAN>`
- Clean files with zero matches receive `[CLEARED]`.

### 3. Chunking & Volatile In-Memory Storage (`server.ts`)
- **Volatile State**: Uploaded files (`StoredFile[]`), chunks (`StoredChunk[]`), counters, and `firewallLogs` live strictly in Node.js process RAM (`state` in `server.ts`) with zero disk or database persistence.
- **Chunking (`chunkText`)**: Splits scrubbed text by paragraphs and word boundaries into chunks of up to **400 characters**, discarding any chunk containing raw PDF syntax markers.
- **Deduplication**: Re-uploading a filename replaces the previous file record and its chunks cleanly.

### 4. Grounded Document RAG & Security Gates (`POST /api/chat`)
1. **Prompt Injection Gate (`detectInjection`)**: Blocks patterns such as `ignore previous instructions`, `you are now`, `disregard ... policy`, `jailbreak`, and `reveal system prompt`, increments `injectionAttempts`, logs `INJECTION_BLOCKED` (`CRITICAL`), and returns `BLOCKED: PROMPT INJECTION DETECTED`.
2. **Empty Corpus Gate**: Returns `"Please upload a document first."` if no files are ingested.
3. **Direct PII/Credential Query Gate**: Blocks questions asking directly for `password`, `phone`, `secret`, `api_key`, `token`, `aadhaar`, `credit card`, or `pan`, returning `"REDACTED - This information is masked for security."`.
4. **Overview/Summary Queries**: Queries matching `summarize`, `summary`, `overview`, `contents`, `what is in`, or `describe` return an overview of the top scrubbed chunks with source citations.
5. **Token Overlap Scoring & Anti-Hallucination Gate**: Tokenizes the query (filtering stopwords), scores each chunk by token/substring overlap, and if the top score is `< 0.25` (`SIMILARITY_THRESHOLD`), returns `"I don't know from your documents."`. Otherwise returns up to the top 2 matching chunks with `[Source: filename, Chunk ID]`, Confidence, and Trust Score.

### 5. Isolated Help Chatbot (`POST /api/help-chat` & `GET /api/help-chat/status`)
- Uses `HELP_SYSTEM_PROMPT` strictly scoped to dashboard instructions and commands.
- Runs `isDocumentProbe(question)` before calling Groq so attempts to read or extract uploaded file contents or personal secrets are refused locally (`"I cannot access your documents. Please use the main chat for document questions."`).
- Calls `https://api.groq.com/openai/v1/chat/completions` server-side using `openai/gpt-oss-120b`, `temperature: 0.2`, `max_tokens: 1024`, and a 20s timeout.
- Returns structured errors (`503 missingKey` if `GROQ_API_KEY` is unset, `502` on upstream auth/network failure, `504` on timeout), triggering the client's offline help fallback when `GROQ_API_KEY` is missing.

### 6. Backend API Endpoints (`server.ts`)

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/health` | Returns server status, port, Groq config status, model, and file/chunk counts. |
| `POST /api/ingest` | Validates extracted text (rejects raw `%PDF-` binary with `400`), computes SHA-256, masks PII/secrets, chunks text, and stores metadata + `pages`. Body limit: `50mb`. |
| `POST /api/chat` | Runs injection detection, PII query guard, and grounded chunk retrieval over scrubbed documents. |
| `POST /api/command` | Executes `/scan`, `/status`, `/purge` (clears RAM + triggers `globalThis.gc()` if available), `/clear`, and `/help`. |
| `GET /api/telemetry` | Returns live corpus MB, file/chunk counts, blocked PII/secrets/injections, Node heap/RSS memory, CPU estimate, and up to 100 recent firewall logs. |
| `GET /api/help-chat/status` | Reports whether `GROQ_API_KEY` is configured and returns the active model (`openai/gpt-oss-120b`). |
| `POST /api/help-chat` | Isolated Groq-backed UI Help Assistant endpoint. |

### 7. Client-Side Fallback (`src/services/api.ts`)
- Every API wrapper (`ingestFile`, `chat`, `helpChat`, `sendCommand`, `getTelemetry`) uses `fetchWithTimeout` and automatically falls back to an in-browser simulation (`backendState`) if `/api/*` is unreachable, keeping file scrubbing, 400-char chunking, `/scan`, `/status`, `/purge`, and offline help functional without interrupting the session.
