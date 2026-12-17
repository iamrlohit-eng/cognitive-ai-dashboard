import { useCallback, useEffect, useRef, useState } from 'react';
import ChatPanel from './components/ChatPanel';
import CompanionChatbot from './components/CompanionChatbot';
import Dashboard from './components/Dashboard';
import Editor from './components/Editor';
import FileExplorer from './components/FileExplorer';
import LandingPage from './components/LandingPage';
import LoginGate from './components/LoginGate';
import Terminal from './components/Terminal';
import TitlePage from './components/TitlePage';
import { LogOut } from 'lucide-react';
import {
  completeSessionFromToken,
  exchangeGoogleCode,
  getAuthStatus,
  getTelemetry,
  ingestFile,
  logoutAuth,
  sendCommand,
} from './services/api';
import type {
  AuthUser,
  HostFile,
  ShellLogEntry,
  TerminalLogEntry,
} from './types';
import {
  computeSha256Hex,
  getBadge,
  scanContentLocally,
} from './utils/badges';
import { extractTextFromFile } from './utils/fileExtractor';
import { formatTimestamp } from './utils/formatter';
import {
  DEFAULT_IDE_LAYOUT,
  loadIdeLayout,
  saveIdeLayout,
  stepFontPreset,
  type IdeLayoutPreferences,
} from './utils/ideLayout';

type ScreenStage = 'title' | 'landing' | 'gate' | 'workspace';
type WorkspaceTab = 'editor' | 'chat' | 'developer';
type MobilePane = 'files' | 'editor' | 'chat';

export default function App() {
  const [stage, setStage] = useState<ScreenStage>('title');
  const [hasUnlockedOnce, setHasUnlockedOnce] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);
  const [initialAuthError, setInitialAuthError] = useState<string | null>(null);
  const [initialAuthNotice, setInitialAuthNotice] = useState<string | null>(null);
  const [headerAvatarError, setHeaderAvatarError] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('editor');
  const [mobilePane, setMobilePane] = useState<MobilePane>('editor');
  const [backendOnline, setBackendOnline] = useState(true);

  const [files, setFiles] = useState<HostFile[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [shellLogs, setShellLogs] = useState<ShellLogEntry[]>([
    {
      id: 'init-shell',
      level: 'success',
      message: '[ONLINE] Cognitive AI Engine Ready (/api/* Security Backend)',
      timestamp: formatTimestamp(),
    },
  ]);

  const [terminalLogs, setTerminalLogs] = useState<TerminalLogEntry[]>([
    {
      id: 'init-term',
      type: 'output',
      text: '[READY] Terminal Ready · Type /help for available commands',
      timestamp: formatTimestamp(),
    },
  ]);

  const [ideLayout, setIdeLayout] = useState<IdeLayoutPreferences>(() =>
    loadIdeLayout()
  );

  const quickUploadInputRef = useRef<HTMLInputElement | null>(null);
  const workspaceRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    saveIdeLayout(ideLayout);
    const el = workspaceRootRef.current;
    if (el) {
      el.style.setProperty('--files-w', `${ideLayout.filesWidth}px`);
      el.style.setProperty('--chat-w', `${ideLayout.chatWidth}px`);
      el.style.setProperty('--shell-h', `${ideLayout.shellHeight}px`);
      el.style.setProperty('--terminal-h', `${ideLayout.terminalHeight}px`);
    }
  }, [ideLayout, stage]);

  const startPaneResize = useCallback(
    (
      axis: 'files' | 'chat' | 'shell' | 'terminal',
      event: React.PointerEvent<HTMLDivElement>
    ) => {
      event.preventDefault();
      const startX = event.clientX;
      const startY = event.clientY;
      const initial = { ...ideLayout };
      const isCol = axis === 'files' || axis === 'chat';
      const prevCursor = document.body.style.cursor;
      const prevSelect = document.body.style.userSelect;
      document.body.style.cursor = isCol ? 'col-resize' : 'row-resize';
      document.body.style.userSelect = 'none';

      const handleMove = (moveEvent: PointerEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        setIdeLayout((prev) => {
          if (axis === 'files') {
            return {
              ...prev,
              filesWidth: Math.max(180, Math.min(460, initial.filesWidth + dx)),
            };
          }
          if (axis === 'chat') {
            return {
              ...prev,
              chatWidth: Math.max(280, Math.min(580, initial.chatWidth - dx)),
            };
          }
          if (axis === 'shell') {
            return {
              ...prev,
              shellHeight: Math.max(72, Math.min(320, initial.shellHeight - dy)),
            };
          }
          return {
            ...prev,
            terminalHeight: Math.max(
              96,
              Math.min(420, initial.terminalHeight - dy)
            ),
          };
        });
      };

      const handleUp = () => {
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
    },
    [ideLayout]
  );

  const stepPaneFont = useCallback(
    (
      pane: 'filesFont' | 'editorFont' | 'chatFont' | 'terminalFont',
      delta: -1 | 1
    ) => {
      setIdeLayout((prev) => ({
        ...prev,
        [pane]: stepFontPreset(prev[pane], delta),
      }));
    },
    []
  );

  const appendShellLog = useCallback(
    (level: ShellLogEntry['level'], message: string) => {
      setShellLogs((prev) => [
        ...prev.slice(-99),
        {
          id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          level,
          message,
          timestamp: formatTimestamp(),
        },
      ]);
    },
    []
  );

  const appendTerminalLog = useCallback(
    (type: TerminalLogEntry['type'], text: string) => {
      setTerminalLogs((prev) => [
        ...prev.slice(-149),
        {
          id: `tm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type,
          text,
          timestamp: formatTimestamp(),
        },
      ]);
    },
    []
  );

  const checkBackendHealth = useCallback(async () => {
    const telemetry = await getTelemetry();
    setBackendOnline((prev) => {
      if (prev !== telemetry.online && stage === 'workspace') {
        appendShellLog(
          telemetry.online ? 'success' : 'error',
          telemetry.online
            ? '[ONLINE] Connected to Cognitive AI security backend (/api/*)'
            : '[FALLBACK] Security backend unreachable — running browser fallback'
        );
      }
      return telemetry.online;
    });
    return telemetry.online;
  }, [appendShellLog, stage]);

  useEffect(() => {
    setHeaderAvatarError(false);
  }, [authUser?.avatarUrl]);

  useEffect(() => {
    let handledRedirectToken = false;

    if (typeof window !== 'undefined') {
      const hashRaw = window.location.hash.startsWith('#')
        ? window.location.hash.slice(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashRaw);
      const queryParams = new URLSearchParams(window.location.search);

      const type =
        hashParams.get('type') ||
        queryParams.get('auth_type') ||
        queryParams.get('type');
      const accessToken = hashParams.get('access_token');
      const authCode = queryParams.get('auth_code') || queryParams.get('code');
      const authVerified = queryParams.get('auth_verified');
      const errDesc =
        hashParams.get('error_description') ||
        hashParams.get('error') ||
        queryParams.get('auth_error') ||
        queryParams.get('error_description') ||
        queryParams.get('error');

      if (type === 'recovery' && accessToken) {
        handledRedirectToken = true;
        setRecoveryToken(accessToken);
        setStage('gate');
        window.history.replaceState(null, '', window.location.pathname);
      } else if (accessToken) {
        handledRedirectToken = true;
        window.history.replaceState(null, '', window.location.pathname);
        void completeSessionFromToken(accessToken).then((res) => {
          if (res.ok && res.user) {
            setAuthUser(res.user);
            setInitialAuthError(null);
          } else {
            setInitialAuthError(
              res.error || 'Email verification link expired. Please sign in again.'
            );
          }
          setStage('gate');
        });
      } else if (authCode) {
        let pendingFlowId: string | null = null;
        try {
          pendingFlowId = window.sessionStorage.getItem('sb_pending_flow_id');
          window.sessionStorage.removeItem('sb_pending_flow_id');
        } catch {
          pendingFlowId = null;
        }
        window.history.replaceState(null, '', window.location.pathname);
        if (pendingFlowId) {
          handledRedirectToken = true;
          void exchangeGoogleCode(authCode, pendingFlowId).then((res) => {
            if (res.ok && res.user) {
              setAuthUser(res.user);
              setInitialAuthError(null);
            } else {
              setInitialAuthError(res.error || 'Google authentication failed.');
            }
            setStage('gate');
          });
        } else {
          setInitialAuthNotice(
            'Verification link processed. Sign in below with your email and password, or click Continue with Google.'
          );
          setStage('gate');
        }
      } else if (authVerified === '1') {
        handledRedirectToken = true;
        window.history.replaceState(null, '', window.location.pathname);
        void getAuthStatus().then((status) => {
          if (status.authenticated && status.user) {
            setAuthUser(status.user);
          } else {
            setInitialAuthNotice(
              'Email verification confirmed. Sign in below with your email and password, or click Continue with Google.'
            );
          }
          setStage('gate');
        });
      } else if (errDesc) {
        setInitialAuthError(errDesc);
        setStage('gate');
        window.history.replaceState(null, '', window.location.pathname);
      }
    }

    checkBackendHealth();
    if (!handledRedirectToken) {
      void getAuthStatus().then((status) => {
        if (status.authenticated && status.user) {
          setAuthUser(status.user);
        }
      });
    }
    const interval = setInterval(checkBackendHealth, 5000);
    return () => clearInterval(interval);
  }, [checkBackendHealth]);

  const handleUploadFiles = async (fileList: FileList) => {
    setIsUploading(true);
    setUploadError(null);
    const newFiles: HostFile[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const rawFile = fileList[i];
      let extracted;
      try {
        extracted = await extractTextFromFile(rawFile);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'PDF extraction failed. This PDF is scanned image, please upload .txt version.';
        setUploadError(message);
        appendShellLog('error', `[UPLOAD ERROR] ${rawFile.name}: ${message}`);
        appendTerminalLog('error', `[UPLOAD ERROR] ${rawFile.name}: ${message}`);
        continue;
      }

      const content = extracted.text;
      const localScan = scanContentLocally(content);
      const localHash = await computeSha256Hex(content);

      const res = await ingestFile(rawFile.name, content);
      const online = Boolean(res.ok);
      if (online || !res.message) {
        setBackendOnline(online);
      }

      if (!res.ok && res.message) {
        setUploadError(res.message);
        appendShellLog('error', `[INGEST REJECTED] ${rawFile.name}: ${res.message}`);
        appendTerminalLog('error', `[INGEST REJECTED] ${rawFile.name}: ${res.message}`);
        continue;
      }

      const piiCount =
        online && res.pii_masked !== undefined
          ? res.pii_masked
          : localScan.piiCount;
      const secretCount =
        online && res.secrets_found !== undefined
          ? res.secrets_found
          : localScan.secretCount;
      const hash = res.hash || localHash;
      const badge = getBadge(piiCount, secretCount).label;
      const chunksCount = res.chunks ?? 1;

      const hostFile: HostFile = {
        id: `file-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        name: rawFile.name,
        content,
        scrubbedContent: res.scrubbed_content || localScan.scrubbedContent,
        sizeBytes: rawFile.size || new Blob([content]).size,
        hash,
        shortHash: hash.slice(0, 6),
        badge,
        piiCount,
        secretCount,
        chunksCount,
        pagesCount: extracted.pagesCount,
        isPdf: extracted.isPdf,
        status: extracted.status,
        uploadedAt: formatTimestamp(),
        syncedToBackend: online,
      };

      newFiles.push(hostFile);

      if (online) {
        appendShellLog(
          secretCount > 0 ? 'error' : piiCount > 0 ? 'warning' : 'success',
          `[INGEST] ${rawFile.name} -> [${badge}] (${extracted.pagesCount} Pages, ${chunksCount} Chunks, ${piiCount} PII, ${secretCount} Secrets, SHA:${hash.slice(0, 8)})`
        );
      } else {
        appendShellLog(
          'warning',
          `[LOCAL ONLY] ${rawFile.name} (${res.message || 'Backend fallback'}) [${badge}]`
        );
      }
    }

    if (newFiles.length > 0) {
      setFiles((prev) => [
        ...prev.filter((existing) => !newFiles.some((nf) => nf.name === existing.name)),
        ...newFiles,
      ]);
      setSelectedFileId(newFiles[newFiles.length - 1].id);
      setMobilePane('editor');
    }

    setIsUploading(false);
  };

  const handleExecuteCommand = async (rawCommand: string) => {
    const command = rawCommand.trim();
    appendTerminalLog('command', `> ${command}`);

    if (command === '/clear') {
      setTerminalLogs([
        {
          id: `clr-${Date.now()}`,
          type: 'output',
          text: '[SYNC] Terminal buffer cleared',
          timestamp: formatTimestamp(),
        },
      ]);
      return;
    }

    const res = await sendCommand(command);
    setBackendOnline(Boolean(res.ok));

    if (command === '/purge') {
      setFiles([]);
      setSelectedFileId(null);
      appendShellLog(
        res.ok ? 'success' : 'warning',
        res.ok
          ? `[PURGE] ${res.result}`
          : '[VOLATILE ERASURE] Local workspace memory purged (Backend SYNC OFFLINE)'
      );
      appendTerminalLog(
        res.ok ? 'output' : 'warning',
        res.ok
          ? res.result
          : '[VOLATILE ERASURE] Local session files wiped; backend at 127.0.0.1:8000 is offline'
      );
      return;
    }

    if (command === '/help' && !res.ok) {
      appendTerminalLog(
        'output',
        'Commands: /scan (PII & Secret audit) | /status (Backend health) | /purge (Volatile erasure) | /clear (Clear terminal)'
      );
      return;
    }

    if (res.ok) {
      appendTerminalLog('output', res.result);
      appendShellLog('success', `[CMD ${command}] ${res.result}`);
    } else {
      appendTerminalLog('error', res.result);
      appendShellLog('error', res.result);
    }
  };

  const handleShellScan = () => handleExecuteCommand('/scan');
  const handleShellPurge = () => handleExecuteCommand('/purge');
  const handleShellStatus = async () => {
    const online = await checkBackendHealth();
    const res = await sendCommand('/status');
    if (res.ok) {
      appendShellLog('success', `[STATUS] ${res.result}`);
      appendTerminalLog('output', res.result);
    } else {
      appendShellLog(
        online ? 'success' : 'error',
        online
          ? '[STATUS] FastAPI backend online on 127.0.0.1:8000'
          : '[SYNC OFFLINE] Local FastAPI backend is offline'
      );
    }
  };

  const selectedFile = files.find((f) => f.id === selectedFileId) ?? null;

  const navigateToStage = useCallback((nextStage: ScreenStage) => {
    setStage(nextStage);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const renderActiveStage = () => {
    if (stage === 'title') {
      return (
        <TitlePage
          backendOnline={backendOnline}
          onEnterEntryPage={() => navigateToStage('landing')}
          onSkipToGate={() =>
            navigateToStage(hasUnlockedOnce ? 'workspace' : 'gate')
          }
        />
      );
    }

    if (stage === 'landing') {
      return (
        <LandingPage
          backendOnline={backendOnline}
          hasActiveSession={hasUnlockedOnce}
          onBackToTitle={() => navigateToStage('title')}
          onLaunch={() =>
            navigateToStage(hasUnlockedOnce ? 'workspace' : 'gate')
          }
        />
      );
    }

    if (stage === 'gate') {
      return (
        <LoginGate
          authUser={authUser}
          recoveryToken={recoveryToken}
          initialAuthError={initialAuthError}
          initialAuthNotice={initialAuthNotice}
          onClearRecoveryToken={() => setRecoveryToken(null)}
          onAuthChange={setAuthUser}
          onBack={() => setStage('landing')}
          onUnlock={() => {
            if (!authUser) return;
            setHasUnlockedOnce(true);
            setStage('workspace');
          }}
        />
      );
    }

    return (
      <div
        ref={workspaceRootRef}
        className="h-screen w-screen bg-[#FAFAFA] text-[#050505] flex flex-col overflow-hidden"
      >
      {/* Hidden input for Editor empty-state upload trigger */}
      <input
        ref={quickUploadInputRef}
        type="file"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleUploadFiles(e.target.files);
            e.target.value = '';
          }
        }}
        className="hidden"
      />

      {/* TOP BAR (52px height) */}
      <header className="h-[52px] shrink-0 border-b border-[#EBEBEB] bg-white px-3 sm:px-5 flex items-center justify-between gap-3">
        {/* Left: Logo */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setActiveTab('editor')}
            className="text-xs sm:text-sm font-bold tracking-tight text-[#050505] whitespace-nowrap shrink-0 cursor-pointer"
          >
            ◉ Cognitive AI
          </button>
          <span className="hidden xl:inline text-[11px] text-[#737373] whitespace-nowrap">
            Zero-Retention Workspace
          </span>
        </div>

        {/* Center: Tabs */}
        <nav
          aria-label="Workspace Views"
          className="inline-flex items-center gap-1 p-1 rounded-xl border border-[#EBEBEB] bg-[#FAFAFA] shrink-0"
        >
          <button
            type="button"
            onClick={() => {
              setActiveTab('editor');
              setMobilePane('editor');
            }}
            className={`px-3 py-1 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'editor'
                ? 'bg-[#171717] text-white font-semibold'
                : 'text-[#666666] hover:text-[#050505]'
            }`}
          >
            Editor
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('chat');
              setMobilePane('chat');
            }}
            className={`px-3 py-1 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'chat'
                ? 'bg-[#171717] text-white font-semibold'
                : 'text-[#666666] hover:text-[#050505]'
            }`}
          >
            Chat
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('developer')}
            className={`px-3 py-1 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'developer'
                ? 'stitch-cta-orange text-white font-semibold'
                : 'text-[#666666] hover:text-[#050505]'
            }`}
          >
            Developer Mode
          </button>
          <button
            type="button"
            onClick={() => navigateToStage('landing')}
            className="px-3 py-1 rounded-lg text-xs text-[#666666] hover:text-[#050505] transition-colors cursor-pointer whitespace-nowrap"
          >
            Overview
          </button>
        </nav>

        {/* Right: User & Backend Status Badge */}
        <div className="flex items-center gap-2.5 shrink-0">
          {authUser && (
            <div className="inline-flex items-center gap-2 px-2 sm:px-2.5 py-1 rounded-lg border border-[#EBEBEB] bg-[#FAFAFA] text-[11px] text-[#262626]">
              {authUser.avatarUrl && !headerAvatarError ? (
                <img
                  src={authUser.avatarUrl}
                  alt={authUser.fullName || authUser.name}
                  referrerPolicy="no-referrer"
                  onError={() => setHeaderAvatarError(true)}
                  className="w-5 h-5 rounded-full object-cover border border-[#E5E5E5] shrink-0"
                />
              ) : (
                <span className="w-5 h-5 rounded-full bg-[#FF6A00]/15 text-[#FF6A00] font-semibold text-[10px] inline-flex items-center justify-center shrink-0">
                  {(authUser.fullName || authUser.name || authUser.email)
                    .slice(0, 1)
                    .toUpperCase()}
                </span>
              )}
              <div className="hidden sm:flex flex-col leading-none min-w-0">
                <span className="font-semibold text-[#050505] truncate max-w-[120px]">
                  {authUser.fullName || authUser.name}
                </span>
                <span className="text-[10px] text-[#737373] truncate max-w-[140px]">
                  {authUser.email}
                </span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await logoutAuth();
                  setAuthUser(null);
                  setHasUnlockedOnce(false);
                  setInitialAuthNotice(null);
                  setInitialAuthError(null);
                  setRecoveryToken(null);
                  navigateToStage('gate');
                }}
                className="inline-flex items-center gap-1 text-[#737373] hover:text-[#B91C1C] transition-colors cursor-pointer pl-1"
                title="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <span className="hidden md:inline font-mono-terminal text-[11px] text-[#737373] tabular-nums whitespace-nowrap">
            /api/*
          </span>
          <span
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
              backendOnline
                ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
                : 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
            }`}
          >
            {backendOnline ? '● ONLINE' : '● LOCAL READY'}
          </span>
        </div>
      </header>

      {/* Mobile Pane Switcher (< lg) */}
      {activeTab !== 'developer' && (
        <div className="lg:hidden border-b border-[#EBEBEB] bg-white grid grid-cols-3 text-xs shrink-0">
          <button
            type="button"
            onClick={() => setMobilePane('files')}
            className={`py-2 text-center border-r border-[#EBEBEB] cursor-pointer ${
              mobilePane === 'files'
                ? 'bg-[#FFF7ED] text-[#FF6A00] font-semibold'
                : 'text-[#666666]'
            }`}
          >
            Host Files ({files.length})
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('editor')}
            className={`py-2 text-center border-r border-[#EBEBEB] cursor-pointer ${
              mobilePane === 'editor'
                ? 'bg-[#FFF7ED] text-[#FF6A00] font-semibold'
                : 'text-[#666666]'
            }`}
          >
            Editor &amp; Shell
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('chat')}
            className={`py-2 text-center cursor-pointer ${
              mobilePane === 'chat'
                ? 'bg-[#FFF7ED] text-[#FF6A00] font-semibold'
                : 'text-[#666666]'
            }`}
          >
            Chat
          </button>
        </div>
      )}

      {/* MAIN 3-COLUMN WORKSPACE */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <div
          className={`${
            mobilePane === 'files' ? 'flex flex-1' : 'hidden'
          } lg:flex lg:flex-none min-h-0`}
        >
          <FileExplorer
            files={files}
            selectedFileId={selectedFileId}
            isUploading={isUploading}
            uploadError={uploadError}
            fontSize={ideLayout.filesFont}
            onStepFont={(delta) => stepPaneFont('filesFont', delta)}
            onDismissError={() => setUploadError(null)}
            onSelectFile={(file) => {
              setSelectedFileId(file.id);
              setMobilePane('editor');
            }}
            onUploadFiles={handleUploadFiles}
          />
        </div>

        {/* Vertical IDE Splitter: Files <-> Editor */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Host Files width"
          onPointerDown={(e) => startPaneResize('files', e)}
          onDoubleClick={() =>
            setIdeLayout((prev) => ({
              ...prev,
              filesWidth: DEFAULT_IDE_LAYOUT.filesWidth,
            }))
          }
          title="Drag to resize Host Files · Double-click to reset"
          className="hidden lg:flex w-1.5 shrink-0 bg-[#F5F5F5] hover:bg-[#FF6A00]/25 active:bg-[#FF6A00]/45 cursor-col-resize items-center justify-center transition-colors select-none touch-none"
        >
          <span className="h-10 w-0.5 rounded-full bg-[#D4D4D4]" />
        </div>

        <div
          className={`${
            mobilePane === 'editor' ? 'flex' : 'hidden'
          } lg:flex flex-1 min-w-0 min-h-0`}
        >
          <Editor
            file={selectedFile}
            shellLogs={shellLogs}
            backendOnline={backendOnline}
            fontSize={ideLayout.editorFont}
            onStepFont={(delta) => stepPaneFont('editorFont', delta)}
            onStartShellResize={(e) => startPaneResize('shell', e)}
            onResetShellHeight={() =>
              setIdeLayout((prev) => ({
                ...prev,
                shellHeight: DEFAULT_IDE_LAYOUT.shellHeight,
              }))
            }
            onRunScan={handleShellScan}
            onPurge={handleShellPurge}
            onCheckStatus={handleShellStatus}
            onTriggerUpload={() => quickUploadInputRef.current?.click()}
          />
        </div>

        {/* Vertical IDE Splitter: Editor <-> Chat */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Chat Panel width"
          onPointerDown={(e) => startPaneResize('chat', e)}
          onDoubleClick={() =>
            setIdeLayout((prev) => ({
              ...prev,
              chatWidth: DEFAULT_IDE_LAYOUT.chatWidth,
            }))
          }
          title="Drag to resize Chat Panel · Double-click to reset"
          className="hidden lg:flex w-1.5 shrink-0 bg-[#F5F5F5] hover:bg-[#FF6A00]/25 active:bg-[#FF6A00]/45 cursor-col-resize items-center justify-center transition-colors select-none touch-none"
        >
          <span className="h-10 w-0.5 rounded-full bg-[#D4D4D4]" />
        </div>

        <div
          className={`${
            mobilePane === 'chat' ? 'flex flex-1' : 'hidden'
          } lg:flex lg:flex-none min-h-0`}
        >
          <ChatPanel
            fontSize={ideLayout.chatFont}
            onStepFont={(delta) => stepPaneFont('chatFont', delta)}
            onBackendStatusChange={setBackendOnline}
          />
        </div>
      </main>

      {/* Horizontal IDE Splitter: Workspace <-> Terminal */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize Terminal height"
        onPointerDown={(e) => startPaneResize('terminal', e)}
        onDoubleClick={() =>
          setIdeLayout((prev) => ({
            ...prev,
            terminalHeight: DEFAULT_IDE_LAYOUT.terminalHeight,
          }))
        }
        title="Drag to resize Terminal · Double-click to reset"
        className="h-1.5 shrink-0 border-t border-[#EBEBEB] bg-[#F5F5F5] hover:bg-[#FF6A00]/25 active:bg-[#FF6A00]/45 cursor-row-resize flex items-center justify-center transition-colors select-none touch-none"
      >
        <span className="w-10 h-0.5 rounded-full bg-[#D4D4D4]" />
      </div>

      {/* BOTTOM TERMINAL */}
      <Terminal
        logs={terminalLogs}
        fontSize={ideLayout.terminalFont}
        onStepFont={(delta) => stepPaneFont('terminalFont', delta)}
        onExecuteCommand={handleExecuteCommand}
      />

      {/* DEVELOPER MODE OVERLAY */}
      {activeTab === 'developer' && (
        <Dashboard
          onBackToEditor={() => setActiveTab('editor')}
          onBackendStatusChange={setBackendOnline}
        />
      )}
    </div>
    );
  };

  return (
    <>
      {renderActiveStage()}
      <CompanionChatbot
        stage={stage}
        backendOnline={backendOnline}
        onBackendStatusChange={setBackendOnline}
      />
    </>
  );
}
