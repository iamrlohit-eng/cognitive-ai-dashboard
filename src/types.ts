export type SecurityBadgeType = 'CLEARED' | 'PII RISK' | 'SECRETS';

export interface HostFile {
  id: string;
  name: string;
  content: string;
  scrubbedContent: string;
  sizeBytes: number;
  hash: string;
  shortHash: string;
  badge: SecurityBadgeType;
  piiCount: number;
  secretCount: number;
  chunksCount: number;
  pagesCount?: number;
  isPdf?: boolean;
  status?: 'EXTRACTED' | 'ERROR';
  uploadedAt: string;
  syncedToBackend: boolean;
}

export interface ChatSource {
  file?: string;
  filename?: string;
  chunk?: number | string;
  score?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'ai' | 'system';
  text: string;
  sources?: ChatSource[];
  confidence?: string | number;
  trustScore?: string | number;
  provider?: string;
  model?: string;
  engine?: string;
  isUnknown?: boolean;
  isOffline?: boolean;
  timestamp: string;
}

export interface ShellLogEntry {
  id: string;
  level: 'info' | 'success' | 'warning' | 'error';
  message: string;
  timestamp: string;
}

export interface TerminalLogEntry {
  id: string;
  type: 'command' | 'output' | 'error' | 'warning';
  text: string;
  timestamp: string;
}

export interface FirewallLogItem {
  timestamp: string;
  action: string;
  detail?: string;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
}

export interface TelemetryData {
  online: boolean;
  port: number;
  latencyMs: number;
  total_data_mb: number;
  total_files: number;
  total_chunks: number;
  pii_blocked: number;
  injection_attempts: number;
  secrets_blocked: number;
  vram_usage: string;
  cpu_usage: string;
  firewall_logs: FirewallLogItem[];
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  fullName?: string;
  avatarUrl?: string;
  updatedAt?: string;
  provider: 'google' | 'email';
}

export interface AuthStatus {
  configured: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  redirectUri?: string;
  error?: string;
}

