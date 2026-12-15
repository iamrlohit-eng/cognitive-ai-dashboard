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
import { getTelemetry, ingestFile, sendCommand } from './services/api';
import type { HostFile, ShellLogEntry, TerminalLogEntry } from './types';
import {
  computeSha256Hex,
  getBadge,
  scanContentLocally,
} from './utils/badges';
import { extractTextFromFile } from './utils/fileExtractor';
import { formatTimestamp } from './utils/formatter';

type ScreenStage = 'title' | 'landing' | 'gate' | 'workspace';
type WorkspaceTab = 'editor' | 'chat' | 'developer';
type MobilePane = 'files' | 'editor' | 'chat';

export default function App() {
  const [stage, setStage] = useState<ScreenStage>('title');
  const [hasUnlockedOnce, setHasUnlockedOnce] = useState(false);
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

  const quickUploadInputRef = useRef<HTMLInputElement | null>(null);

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
    checkBackendHealth();
    const interval = setInterval(checkBackendHealth, 5000);
    return () => clearInterval(interval);
  }, [checkBackendHealth]);

  const handleUploadFiles = async (fileList: FileList) => {
    setIsUploading(true);
    setUploadError(null);
    const newFiles: HostFile[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const rawFile = fileList[i];
      const extracted = await extractTextFromFile(rawFile);

      if (!extracted.ok) {
        const errMsg =
          extracted.error ||
          'PDF extraction failed. This PDF is scanned image, please upload .txt version.';
        setUploadError(errMsg);
        appendShellLog('error', `[UPLOAD ERROR] ${rawFile.name}: ${errMsg}`);
        appendTerminalLog('error', `[UPLOAD ERROR] ${rawFile.name}: ${errMsg}`);
        continue;
      }

      const content = extracted.text;
      const localScan = scanContentLocally(content);
      const localHash = await computeSha256Hex(content);

      const res = await ingestFile(rawFile.name, content, extracted.pages);
      if (!res.ok) {
        const errMsg = res.message || 'PDF Parse Error - Upload .txt version';
        setUploadError(errMsg);
        appendShellLog('error', `[INGEST ERROR] ${rawFile.name}: ${errMsg}`);
        appendTerminalLog('error', `[INGEST ERROR] ${rawFile.name}: ${errMsg}`);
        continue;
      }

      const online = !res.simulated;
      setBackendOnline(online);

      const piiCount =
        online && res.pii_masked !== undefined
          ? res.pii_masked
          : localScan.piiCount;
      const secretCount =
        online && res.secrets_found !== undefined
          ? res.secrets_found
          : localScan.secretCount;
      const hash = res.hash || localHash;
      const pages = res.pages ?? extracted.pages;
      const chunksCount = res.chunks ?? 1;
      const badge = getBadge(piiCount, secretCount).label;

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
        pages,
        isPdf: extracted.isPdf,
        extractionStatus: 'EXTRACTED',
        uploadedAt: formatTimestamp(),
        syncedToBackend: online,
      };

      newFiles.push(hostFile);

      if (online) {
        appendShellLog(
          secretCount > 0 ? 'error' : piiCount > 0 ? 'warning' : 'success',
          `[INGEST] ${rawFile.name} -> [${badge}] (${pages} Pages, ${chunksCount} Chunks, ${piiCount} PII, ${secretCount} Secrets, SHA:${hash.slice(0, 8)})`
        );
      } else {
        appendShellLog(
          'warning',
          `[LOCAL ONLY] ${rawFile.name} (${pages} Pages, ${chunksCount} Chunks) [${badge}]`
        );
      }
    }

    if (newFiles.length > 0) {
      setFiles((prev) => {
        const uploadedNames = new Set(newFiles.map((f) => f.name));
        const kept = prev.filter((f) => !uploadedNames.has(f.name));
        return [...kept, ...newFiles];
      });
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
          onBack={() => setStage('landing')}
          onUnlock={() => {
            setHasUnlockedOnce(true);
            setStage('workspace');
          }}
        />
      );
    }

    return (
      <div className="h-screen w-screen bg-[#FAFAFA] text-[#050505] flex flex-col overflow-hidden">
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

        {/* Right: Backend Status Badge */}
        <div className="flex items-center gap-3 shrink-0">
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
            onClearUploadError={() => setUploadError(null)}
            onSelectFile={(file) => {
              setSelectedFileId(file.id);
              setMobilePane('editor');
            }}
            onUploadFiles={handleUploadFiles}
          />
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
            onRunScan={handleShellScan}
            onPurge={handleShellPurge}
            onCheckStatus={handleShellStatus}
            onTriggerUpload={() => quickUploadInputRef.current?.click()}
          />
        </div>

        <div
          className={`${
            mobilePane === 'chat' ? 'flex flex-1' : 'hidden'
          } lg:flex lg:flex-none min-h-0`}
        >
          <ChatPanel onBackendStatusChange={setBackendOnline} />
        </div>
      </main>

      {/* BOTTOM TERMINAL (150px) */}
      <Terminal logs={terminalLogs} onExecuteCommand={handleExecuteCommand} />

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
