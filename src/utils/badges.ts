import type { SecurityBadgeType } from '../types';

export interface BadgeMeta {
  label: SecurityBadgeType;
  color: 'green' | 'yellow' | 'red';
  borderClass: string;
  textClass: string;
  bgClass: string;
}

export function getBadge(piiCount: number, secretCount: number): BadgeMeta {
  if (secretCount > 0) {
    return {
      label: 'SECRETS',
      color: 'red',
      borderClass: 'border-[#FECACA]',
      textClass: 'text-[#B91C1C]',
      bgClass: 'bg-[#FEF2F2]',
    };
  }
  if (piiCount > 0) {
    return {
      label: 'PII RISK',
      color: 'yellow',
      borderClass: 'border-[#FDE68A]',
      textClass: 'text-[#B45309]',
      bgClass: 'bg-[#FFFBEB]',
    };
  }
  return {
    label: 'CLEARED',
    color: 'green',
    borderClass: 'border-[#A7F3D0]',
    textClass: 'text-[#047857]',
    bgClass: 'bg-[#ECFDF5]',
  };
}

export interface LocalScanResult {
  piiCount: number;
  secretCount: number;
  scrubbedContent: string;
}

const SECRET_PATTERNS: Array<{ regex: RegExp; replacement: string }> = [
  {
    regex: /(password|passwd|pwd|secret|api_key|apikey|token|access_key)\s*[:=]\s*["']?([^\s"'\n,;]+)["']?/gi,
    replacement: '$1=[REDACTED_SECRET]',
  },
  {
    regex: /\b(sk-[a-zA-Z0-9]{16,}|ghp_[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z\-_]{20,}|xox[baprs]-[a-zA-Z0-9-]{10,})\b/g,
    replacement: '[REDACTED_TOKEN]',
  },
  {
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replacement: '[REDACTED_PRIVATE_KEY]',
  },
];

const PII_PATTERNS: Array<{ regex: RegExp; replacement: string }> = [
  // Aadhaar-like 12 digit numbers (spaced or unspaced)
  {
    regex: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,
    replacement: '[MASKED_AADHAAR]',
  },
  // Phone numbers (international or 10-digit)
  {
    regex: /(\+\d{1,3}[\s-]?)?\b[6-9]\d{9}\b/g,
    replacement: '[MASKED_PHONE]',
  },
  // Email addresses
  {
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: '[MASKED_EMAIL]',
  },
  // SSN-like pattern
  {
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
    replacement: '[MASKED_SSN]',
  },
];

export function scanContentLocally(content: string): LocalScanResult {
  let secretCount = 0;
  let piiCount = 0;
  let scrubbed = content;

  for (const { regex, replacement } of SECRET_PATTERNS) {
    const matches = scrubbed.match(regex);
    if (matches) {
      secretCount += matches.length;
      scrubbed = scrubbed.replace(regex, replacement);
    }
  }

  for (const { regex, replacement } of PII_PATTERNS) {
    const matches = scrubbed.match(regex);
    if (matches) {
      piiCount += matches.length;
      scrubbed = scrubbed.replace(regex, replacement);
    }
  }

  return {
    piiCount,
    secretCount,
    scrubbedContent: scrubbed,
  };
}

export async function computeSha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic hex if SubtleCrypto is unavailable
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0').repeat(8);
}
