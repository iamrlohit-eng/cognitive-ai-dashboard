import type { ChatSource } from '../types';

export function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(4)} MB`;
}

export function formatTimestamp(date: Date = new Date()): string {
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatSourcesList(sources?: ChatSource[]): string[] {
  if (!sources || !Array.isArray(sources) || sources.length === 0) {
    return [];
  }
  return sources.map((src) => {
    if (typeof src === 'string') return src;
    const file = src.file || src.filename || 'unknown';
    const chunk = src.chunk !== undefined ? `, Chunk ${src.chunk}` : '';
    return `[Source: ${file}${chunk}]`;
  });
}

export function formatConfidence(value?: string | number): string {
  if (value === undefined || value === null || value === '') return 'N/A';
  if (typeof value === 'number') {
    return value <= 1 ? `${Math.round(value * 100)}%` : `${Math.round(value)}%`;
  }
  return String(value);
}

export function isUnknownDocumentAnswer(answer: string): boolean {
  const normalized = answer.trim().toLowerCase();
  return (
    normalized === "i don't know from your documents." ||
    normalized.includes("i don't know from your documents")
  );
}
