import { GoogleGenAI } from '@google/genai';

export interface RagChunk {
  id: string;
  chunkId: string;
  filename: string;
  text: string;
}

export interface ScoredRagChunk {
  chunk: RagChunk;
  score: number;
  normalizedScore: number;
  matchedTerms: number;
  exactPhraseHit: boolean;
  bestSentences: string[];
}

export interface GroundedRagResult {
  status: 'ANSWERED' | 'REFUSED_LOW_SIMILARITY';
  answer: string;
  sources: Array<{ file: string; chunk: string; score?: number }>;
  confidence: 'High' | 'Medium' | 'Low';
  trust_score: string;
  engine: 'gemini-4-hydrogen' | 'hybrid-extractive';
  geminiError?: string;
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'did', 'do',
  'does', 'for', 'from', 'give', 'had', 'has', 'have', 'how', 'i', 'in', 'into',
  'is', 'it', 'its', 'me', 'more', 'my', 'of', 'on', 'or', 'our', 'please',
  'show', 'tell', 'that', 'the', 'their', 'them', 'there', 'these', 'they',
  'this', 'those', 'to', 'us', 'was', 'we', 'were', 'what', 'when', 'where',
  'which', 'who', 'whom', 'whose', 'why', 'will', 'with', 'would', 'you', 'your',
  'about', 'regarding', 'share', 'detail', 'details', 'info', 'information',
  'anything', 'something', 'everything', 'find', 'check', 'mention', 'mentioned',
  'say', 'says', 'said', 'document', 'documents', 'file', 'files', 'uploaded',
]);

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) return null;
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env['GEMINI_API_KEY']?.trim());
}

function normalizeStem(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

export function tokenizeText(text: string, keepStopwords = false): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (keepStopwords) return raw;
  const filtered = raw.filter((w) => !STOPWORDS.has(w));
  return filtered.length > 0 ? filtered : raw;
}

export function chunkDocumentText(text: string, filename: string): RagChunk[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const maxChunkChars = 720;
  const overlapChars = 120;
  const rawPieces: string[] = [];

  for (const block of blocks) {
    if (block.length <= maxChunkChars) {
      rawPieces.push(block);
      continue;
    }

    // Split along sentence or line boundaries before falling back to word boundaries
    const sentences = block
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);

    let current = '';
    for (const sentence of sentences) {
      if (sentence.length > maxChunkChars) {
        if (current) {
          rawPieces.push(current.trim());
          current = '';
        }
        // Word-safe split for unusually long unbroken text
        let start = 0;
        while (start < sentence.length) {
          let end = Math.min(start + maxChunkChars, sentence.length);
          if (end < sentence.length) {
            const lastSpace = sentence.lastIndexOf(' ', end);
            if (lastSpace > start + 240) end = lastSpace;
          }
          const slice = sentence.slice(start, end).trim();
          if (slice) rawPieces.push(slice);
          if (end >= sentence.length) break;
          start = Math.max(start + 1, end - overlapChars);
        }
        continue;
      }

      const candidate = current ? `${current} ${sentence}` : sentence;
      if (candidate.length <= maxChunkChars) {
        current = candidate;
      } else {
        if (current) {
          rawPieces.push(current.trim());
          const overlapTail = current.slice(-overlapChars).trim();
          const tailBreak = overlapTail.indexOf(' ');
          const cleanTail =
            tailBreak > 0 && overlapTail.length > 40
              ? overlapTail.slice(tailBreak + 1)
              : '';
          current = cleanTail ? `${cleanTail} ${sentence}` : sentence;
        } else {
          current = sentence;
        }
      }
    }

    if (current.trim()) {
      rawPieces.push(current.trim());
    }
  }

  return rawPieces
    .filter(
      (piece) =>
        !/%PDF-\d/i.test(piece) &&
        !/\b\d+\s+\d+\s+obj\b/.test(piece) &&
        !/\bendobj\b/.test(piece) &&
        !/\/FlateDecode\b/.test(piece)
    )
    .map((piece, idx) => ({
      id: `${filename}::chunk_${idx + 1}`,
      chunkId: String(idx + 1),
      filename,
      text: piece,
    }));
}

export function isOverviewQuestion(question: string): boolean {
  return /\b(summarize|summary|overview|contents|what is in|whats in|describe|explain this|about this document|about the file|key points)\b/i.test(
    question
  );
}

function extractBestSentences(chunkText: string, queryTokens: string[], queryStems: Set<string>): string[] {
  const sentences = chunkText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (sentences.length <= 2) return sentences;

  const ranked = sentences.map((sentence, idx) => {
    const lower = sentence.toLowerCase();
    const sTokens = tokenizeText(sentence, true);
    const sStems = new Set(sTokens.map(normalizeStem));
    let hits = 0;
    for (const qt of queryTokens) {
      if (lower.includes(qt) || sStems.has(normalizeStem(qt))) {
        hits++;
      }
    }
    return { sentence, idx, hits };
  });

  const maxHits = Math.max(...ranked.map((r) => r.hits));
  if (maxHits === 0) return sentences.slice(0, 3);

  const selectedIndices = new Set<number>();
  for (const r of ranked) {
    if (r.hits >= Math.max(1, maxHits - 1)) {
      selectedIndices.add(r.idx);
      if (r.idx + 1 < sentences.length) selectedIndices.add(r.idx + 1);
    }
  }

  return Array.from(selectedIndices)
    .sort((a, b) => a - b)
    .slice(0, 5)
    .map((i) => sentences[i]);
}

export function retrieveTopChunks(
  question: string,
  chunks: RagChunk[],
  limit = 5
): { scored: ScoredRagChunk[]; bestNormalizedScore: number } {
  const qTokens = tokenizeText(question, false);
  if (qTokens.length === 0 || chunks.length === 0) {
    return { scored: [], bestNormalizedScore: 0 };
  }

  const qStems = qTokens.map(normalizeStem);
  const bigrams: string[] = [];
  for (let i = 0; i < qTokens.length - 1; i++) {
    bigrams.push(`${qTokens[i]} ${qTokens[i + 1]}`);
  }

  // Document frequency across chunks for IDF weighting
  const totalDocs = chunks.length;
  const docFreq = new Map<string, number>();
  const chunkTokensList = chunks.map((chunk) => {
    const tokens = tokenizeText(chunk.text, true);
    const stems = new Set(tokens.map(normalizeStem));
    for (const s of new Set(qStems)) {
      if (stems.has(s) || chunk.text.toLowerCase().includes(s)) {
        docFreq.set(s, (docFreq.get(s) || 0) + 1);
      }
    }
    return { tokens, stems };
  });

  const avgLen =
    chunkTokensList.reduce((acc, item) => acc + item.tokens.length, 0) /
    Math.max(1, totalDocs);

  const qLower = question.toLowerCase();

  const scored: ScoredRagChunk[] = chunks.map((chunk, idx) => {
    const lower = chunk.text.toLowerCase();
    const { tokens } = chunkTokensList[idx];
    const tfMap = new Map<string, number>();
    for (const t of tokens) {
      const st = normalizeStem(t);
      tfMap.set(st, (tfMap.get(st) || 0) + 1);
    }

    let bm25 = 0;
    let maxPossibleBm25 = 0;
    let matchedTerms = 0;
    const k1 = 1.4;
    const b = 0.65;

    for (let i = 0; i < qTokens.length; i++) {
      const qt = qTokens[i];
      const qs = qStems[i];
      const df = docFreq.get(qs) || 0;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      maxPossibleBm25 += idf * 1.6;

      let tf = tfMap.get(qs) || 0;
      if (tf === 0 && lower.includes(qt)) {
        tf = 1;
      }

      if (tf > 0) {
        matchedTerms++;
        const denom = tf + k1 * (1 - b + (b * tokens.length) / Math.max(1, avgLen));
        bm25 += idf * ((tf * (k1 + 1)) / denom);
      }
    }

    let exactPhraseHit = false;
    let phraseBonus = 0;
    for (const bg of bigrams) {
      if (lower.includes(bg)) {
        exactPhraseHit = true;
        phraseBonus += 0.22;
      }
    }

    const fileBase = chunk.filename.toLowerCase().replace(/\.[^/.]+$/, '');
    const fileMatchBonus = fileBase.length >= 3 && qLower.includes(fileBase) ? 0.12 : 0;

    const termCoverage = matchedTerms / qTokens.length;
    const bm25Norm = maxPossibleBm25 > 0 ? Math.min(1, bm25 / maxPossibleBm25) : 0;
    const normalizedScore = Math.min(
      1,
      termCoverage * 0.55 + bm25Norm * 0.45 + Math.min(0.28, phraseBonus) + fileMatchBonus
    );

    const bestSentences = extractBestSentences(chunk.text, qTokens, new Set(qStems));

    return {
      chunk,
      score: bm25 + phraseBonus + fileMatchBonus,
      normalizedScore,
      matchedTerms,
      exactPhraseHit,
      bestSentences,
    };
  });

  scored.sort((a, b) => b.normalizedScore - a.normalizedScore || b.score - a.score);
  const top = scored.slice(0, limit);
  return {
    scored: top,
    bestNormalizedScore: top[0]?.normalizedScore ?? 0,
  };
}

async function synthesizeWithGemini(
  question: string,
  contexts: RagChunk[],
  isOverview: boolean
): Promise<{ text?: string; error?: string }> {
  const ai = getGeminiClient();
  if (!ai) return {};

  const contextBlock = contexts
    .map(
      (c, i) =>
        `--- EXCERPT ${i + 1} [Source: ${c.filename}, Chunk ${c.chunkId}] ---\n${c.text}`
    )
    .join('\n\n');

  const systemInstruction = `You are Cognitive AI, a strict, zero-hallucination document intelligence assistant.
Rules:
1. Answer the user's question accurately, clearly, and thoroughly using ONLY the provided scrubbed document excerpts.
2. Include exact details, names, figures, and phrasing from the excerpts where relevant. Do not leave out the direct answer when it is present in the excerpts.
3. Cite supporting excerpts inline as [filename, Chunk X].
4. Preserve all security placeholders such as <MASKED_PHONE>, <MASKED_EMAIL>, <MASKED_AADHAAR>, or <REDACTED_SECRET> exactly as written. Never attempt to guess masked values.
5. ${
    isOverview
      ? 'Provide a crisp, structured summary highlighting the main subjects, key facts, and document contents.'
      : 'If the provided excerpts do NOT contain enough information to answer the question, respond with EXACTLY: "I don\'t know from your documents."'
  }`;

  const prompt = `User Question: ${question}\n\nDocument Excerpts:\n${contextBlock}`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: prompt,
          system_instruction: systemInstruction,
          store: false,
        }),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new Error('Gemini synthesis request timed out'));
          }, 12000);
        }),
      ]);
      const output = interaction.output_text?.trim();
      if (output) {
        return { text: output };
      }
      return { error: 'Gemini returned an empty response.' };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/429|RESOURCE_EXHAUSTED|503|502|500/i.test(msg) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      break;
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  return {
    error:
      lastError instanceof Error
        ? lastError.message
        : 'Unable to complete Gemini synthesis.',
  };
}

export async function answerGroundedQuestion(
  question: string,
  allChunks: RagChunk[],
  fileCount: number,
  similarityThreshold = 0.25
): Promise<GroundedRagResult> {
  const overview = isOverviewQuestion(question);

  if (overview) {
    // Sample evenly across uploaded files/chunks up to 8 chunks for complete coverage
    const step = Math.max(1, Math.floor(allChunks.length / 8));
    const sampled: RagChunk[] = [];
    for (let i = 0; i < allChunks.length && sampled.length < 8; i += step) {
      sampled.push(allChunks[i]);
    }
    if (sampled.length === 0 && allChunks.length > 0) {
      sampled.push(allChunks[0]);
    }

    const geminiOut = await synthesizeWithGemini(question, sampled, true);
    if (geminiOut.text) {
      return {
        status: 'ANSWERED',
        answer: geminiOut.text,
        sources: sampled.map((c) => ({ file: c.filename, chunk: c.chunkId, score: 0.95 })),
        confidence: 'High',
        trust_score: '95%',
        engine: 'gemini-4-hydrogen',
      };
    }

    const overviewLines = sampled.slice(0, 4).map((c) => {
      const cleanPreview = c.text.replace(/\s+/g, ' ').trim();
      return `• [${c.filename}, Chunk ${c.chunkId}] ${cleanPreview}`;
    });

    return {
      status: 'ANSWERED',
      answer: `Grounded Document Overview (${fileCount} file${fileCount === 1 ? '' : 's'}):\n${overviewLines.join('\n')}`,
      sources: sampled.slice(0, 4).map((c) => ({ file: c.filename, chunk: c.chunkId, score: 0.92 })),
      confidence: 'High',
      trust_score: '92%',
      engine: 'hybrid-extractive',
      geminiError: geminiOut.error,
    };
  }

  const { scored, bestNormalizedScore } = retrieveTopChunks(question, allChunks, 5);
  const best = scored[0];

  if (!best || bestNormalizedScore < similarityThreshold) {
    return {
      status: 'REFUSED_LOW_SIMILARITY',
      answer: "I don't know from your documents.",
      sources: [],
      confidence: 'Low',
      trust_score: `${Math.round(bestNormalizedScore * 100)}%`,
      engine: 'hybrid-extractive',
    };
  }

  const qualifying = scored.filter(
    (s) => s.normalizedScore >= Math.max(similarityThreshold, bestNormalizedScore * 0.55)
  );
  const topContexts = (qualifying.length > 0 ? qualifying : [best]).slice(0, 4);

  const geminiOut = await synthesizeWithGemini(
    question,
    topContexts.map((m) => m.chunk),
    false
  );

  const trustPct = Math.min(
    99,
    Math.max(
      76,
      Math.round(
        bestNormalizedScore * 100 +
          (best.exactPhraseHit ? 10 : 0) +
          (topContexts.length > 1 ? 4 : 0)
      )
    )
  );
  const confidence: 'High' | 'Medium' =
    bestNormalizedScore >= 0.45 || best.exactPhraseHit ? 'High' : 'Medium';

  if (geminiOut.text) {
    if (/^["']?I don't know from your documents\.?["']?$/i.test(geminiOut.text.trim())) {
      return {
        status: 'REFUSED_LOW_SIMILARITY',
        answer: "I don't know from your documents.",
        sources: [],
        confidence: 'Low',
        trust_score: `${Math.round(bestNormalizedScore * 100)}%`,
        engine: 'gemini-4-hydrogen',
      };
    }

    return {
      status: 'ANSWERED',
      answer: geminiOut.text,
      sources: topContexts.map((m) => ({
        file: m.chunk.filename,
        chunk: m.chunk.chunkId,
        score: Number(m.normalizedScore.toFixed(2)),
      })),
      confidence,
      trust_score: `${trustPct}%`,
      engine: 'gemini-4-hydrogen',
    };
  }

  // Fallback extractive answer preserving full best-matching sentences (no arbitrary 320-char cutoff)
  const extractiveParts = topContexts.slice(0, 3).map((m) => {
    const focused =
      m.bestSentences.length > 0 ? m.bestSentences.join(' ') : m.chunk.text;
    return `[${m.chunk.filename}, Chunk ${m.chunk.chunkId}]\n${focused}`;
  });

  return {
    status: 'ANSWERED',
    answer: extractiveParts.join('\n\n'),
    sources: topContexts.slice(0, 3).map((m) => ({
      file: m.chunk.filename,
      chunk: m.chunk.chunkId,
      score: Number(m.normalizedScore.toFixed(2)),
    })),
    confidence,
    trust_score: `${trustPct}%`,
    engine: 'hybrid-extractive',
    geminiError: geminiOut.error,
  };
}

export async function extractMultimodalContent(
  base64Data: string,
  mimeType: string,
  filename: string
): Promise<{ ok: boolean; text?: string; error?: string; missingKey?: boolean }> {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      missingKey: true,
      error: 'GEMINI_API_KEY is not configured for multimodal OCR extraction.',
    };
  }

  const normalizedMime = mimeType.toLowerCase();
  let blockType: 'document' | 'image' | 'audio' | 'video' = 'document';
  let instructionPrompt =
    `Extract all text, headings, tables, slide text, labels, and key visual information from "${filename}" verbatim in clean readable plain text. Preserve structure and line breaks.`;

  if (normalizedMime.startsWith('image/')) {
    blockType = 'image';
    instructionPrompt =
      `Perform complete OCR and visual extraction on image "${filename}". Transcribe all visible text verbatim first, then briefly describe key visual details, charts, or UI elements in clean plain text.`;
  } else if (normalizedMime.startsWith('audio/')) {
    blockType = 'audio';
    instructionPrompt =
      `Transcribe all spoken words and key audio content from "${filename}" into clean plain text.`;
  } else if (normalizedMime.startsWith('video/')) {
    blockType = 'video';
    instructionPrompt =
      `Transcribe all spoken dialogue, on-screen text, and summarize key visual frames from video "${filename}" in clean plain text.`;
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: [
            {
              type: blockType,
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: instructionPrompt,
            },
          ],
          system_instruction:
            'You are a high-accuracy document OCR and content extractor. Return only the extracted plain text content without markdown code fences or conversational filler.',
          store: false,
        }),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new Error('Gemini multimodal extraction timed out'));
          }, 30000);
        }),
      ]);

      const extractedText = interaction.output_text?.trim();
      if (extractedText) {
        return { ok: true, text: extractedText };
      }
      return { ok: false, error: 'Gemini returned empty extraction output.' };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/429|RESOURCE_EXHAUSTED|503|502|500/i.test(msg) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      break;
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  return {
    ok: false,
    error:
      lastError instanceof Error
        ? lastError.message
        : 'Multimodal extraction failed.',
  };
}
