import { useEffect, useRef, useState } from 'react';
import { Download, Eye, EyeOff, FileWarning, Play, Shield, Trash2 } from 'lucide-react';
import type { HostFile, ShellLogEntry } from '../types';
import { getBadge } from '../utils/badges';
import { formatMegabytes } from '../utils/formatter';
import { getTextSizeClass, type TextSizePreset } from '../utils/ideLayout';
import TextSizeControl from './TextSizeControl';

interface EditorProps {
  file: HostFile | null;
  shellLogs: ShellLogEntry[];
  backendOnline: boolean;
  fontSize: TextSizePreset;
  onStepFont: (delta: -1 | 1) => void;
  onStartShellResize: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResetShellHeight: () => void;
  onRunScan: () => void;
  onPurge: () => void;
  onCheckStatus: () => void;
  onTriggerUpload: () => void;
}

export default function Editor({
  file,
  shellLogs,
  backendOnline,
  fontSize,
  onStepFont,
  onStartShellResize,
  onResetShellHeight,
  onRunScan,
  onPurge,
  onCheckStatus,
  onTriggerUpload,
}: EditorProps) {
  const [viewMode, setViewMode] = useState<'scrubbed' | 'raw'>('scrubbed');
  const shellEndRef = useRef<HTMLDivElement | null>(null);
  const textClass = getTextSizeClass(fontSize);

  useEffect(() => {
    shellEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [shellLogs]);

  const displayedContent = file
    ? viewMode === 'scrubbed'
      ? file.scrubbedContent
      : file.content
    : '';

  const lines = displayedContent ? displayedContent.split(/\r?\n/) : [];
  const badge = file ? getBadge(file.piiCount, file.secretCount) : null;

  const handleDownloadTxt = () => {
    if (!file) return;
    const baseName = file.name.replace(/\.[^/.]+$/, '');
    const blob = new Blob([displayedContent], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="flex-1 min-w-0 bg-[#FAFAFA] flex flex-col min-h-0">
      {/* Section Header */}
      <div className="px-4 py-2 border-b border-[#EBEBEB] bg-white flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-xs font-bold tracking-wider text-[#050505] whitespace-nowrap">
            EDITOR &amp; SHELL
          </h2>
          {file && badge && (
            <div className="flex items-center gap-2 min-w-0 text-[11px]">
              <span className="font-medium text-[#525252] truncate max-w-[180px]">
                {file.name}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-md border font-mono-terminal font-bold whitespace-nowrap ${badge.borderClass} ${badge.textClass} ${badge.bgClass}`}
              >
                [{badge.label}]
              </span>
              <span className="hidden xl:inline font-mono-terminal text-[#737373] tabular-nums">
                {formatMegabytes(file.sizeBytes)}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <TextSizeControl
            value={fontSize}
            onStep={onStepFont}
            label="Editor & Shell"
          />

          {file && (
            <>
              <button
                type="button"
                onClick={handleDownloadTxt}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E5E5E5] bg-white hover:border-[#171717] text-[11px] font-semibold text-[#171717] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3 h-3" />
                <span>Download as .txt</span>
              </button>

              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#F4F4F5] border border-[#EBEBEB] shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode('scrubbed')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'scrubbed'
                      ? 'bg-white text-[#050505] shadow-xs font-semibold'
                      : 'text-[#666666] hover:text-[#050505]'
                  }`}
                >
                  <EyeOff className="w-3 h-3" />
                  <span>Scrubbed</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === 'raw'
                      ? 'bg-white text-[#050505] shadow-xs font-semibold'
                      : 'text-[#666666] hover:text-[#050505]'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>Raw</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Code / Document Preview */}
      <div className="flex-1 min-h-0 overflow-auto p-3 sm:p-4">
        {!file ? (
          <div className="h-full min-h-[220px] rounded-2xl border border-dashed border-[#D4D4D4] bg-white flex flex-col items-center justify-center p-6 text-center">
            <FileWarning className="w-8 h-8 text-[#A3A3A3] mb-3" />
            <p className="text-sm font-bold text-[#050505] mb-1">
              No Document Loaded
            </p>
            <p className={`${textClass} text-[#666666] mb-4`}>
              Select a host file from the explorer or upload a new file to inspect
            </p>
            <button
              type="button"
              onClick={onTriggerUpload}
              className="stitch-cta-orange px-4 py-2 rounded-xl text-xs font-semibold text-white transition-all cursor-pointer"
            >
              + Upload File
            </button>
          </div>
        ) : (
          <div className={`rounded-xl border border-[#EBEBEB] bg-white p-3 ${textClass} shadow-xs`}>
            <div className="px-3 py-2 mb-3 rounded-lg border border-[#EBEBEB] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-2 font-mono-terminal text-[11px] text-[#666666]">
              <span className="tabular-nums truncate">
                SHA-256:{' '}
                <span className="text-[#050505] font-medium">{file.hash}</span>
              </span>
              <span className="tabular-nums">
                Pages:{' '}
                <span className="text-[#050505] font-semibold">
                  {file.pagesCount ?? 1}
                </span>{' '}
                · Chunks:{' '}
                <span className="text-[#050505] font-semibold">
                  {file.chunksCount}
                </span>{' '}
                · PII:{' '}
                <span className="text-[#B45309] font-semibold">
                  {file.piiCount}
                </span>{' '}
                · Secrets:{' '}
                <span className="text-[#B91C1C] font-semibold">
                  {file.secretCount}
                </span>{' '}
                · Lines:{' '}
                <span className="text-[#050505] font-semibold">
                  {lines.length}
                </span>
              </span>
            </div>

            <div className={`font-mono-terminal ${textClass}`}>
              {lines.map((line, idx) => {
                const hasSecret =
                  line.includes('<REDACTED_') || line.includes('[REDACTED_');
                const hasPii =
                  line.includes('<MASKED_') || line.includes('[MASKED_');

                return (
                  <div
                    key={idx}
                    className={`flex items-start rounded-md px-1.5 py-0.5 ${
                      hasSecret
                        ? 'bg-[#FEF2F2]'
                        : hasPii
                          ? 'bg-[#FFFBEB]'
                          : 'hover:bg-[#FAFAFA]'
                    }`}
                  >
                    <span className="w-10 shrink-0 select-none text-right pr-3 text-[#9CA3AF] tabular-nums">
                      {idx + 1}
                    </span>
                    <pre
                      className={`whitespace-pre-wrap break-words flex-1 ${
                        hasSecret
                          ? 'text-[#B91C1C] font-medium'
                          : hasPii
                            ? 'text-[#B45309] font-medium'
                            : 'text-[#171717]'
                      }`}
                    >
                      {line.length > 0 ? line : ' '}
                    </pre>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Horizontal IDE Resize Splitter for Shell */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize Shell height"
        onPointerDown={onStartShellResize}
        onDoubleClick={onResetShellHeight}
        title="Drag to resize Shell · Double-click to reset"
        className="h-1.5 shrink-0 border-t border-[#EBEBEB] bg-[#F5F5F5] hover:bg-[#FF6A00]/25 active:bg-[#FF6A00]/45 cursor-row-resize flex items-center justify-center transition-colors select-none touch-none"
      >
        <span className="w-10 h-0.5 rounded-full bg-[#D4D4D4]" />
      </div>

      {/* Shell Box */}
      <div className="bg-white flex flex-col shrink-0">
        <div className="px-3.5 py-2 border-b border-[#EBEBEB] bg-[#FAFAFA] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-[#050505] tracking-wider">
              SHELL
            </span>
            <span className="font-mono-terminal text-[11px] text-[#047857] font-medium">
              {backendOnline ? 'ONLINE' : 'SIMULATED'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={onRunScan}
              className="stitch-cta-orange inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold text-white transition-all cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3 h-3" />
              <span>Run / Scan</span>
            </button>
            <button
              type="button"
              onClick={onPurge}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" />
              <span>Purge</span>
            </button>
            <button
              type="button"
              onClick={onCheckStatus}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-[#E5E5E5] bg-white text-[#171717] hover:border-[#171717] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Shield className="w-3 h-3" />
              <span>Status</span>
            </button>
          </div>
        </div>

        <div
          className={`h-[var(--shell-h,120px)] overflow-y-auto px-3.5 py-2 space-y-1 font-mono-terminal ${textClass} bg-white`}
        >
          {shellLogs.map((log) => {
            const colorClass =
              log.level === 'error'
                ? 'text-[#B91C1C]'
                : log.level === 'warning'
                  ? 'text-[#B45309]'
                  : log.level === 'success'
                    ? 'text-[#047857]'
                    : 'text-[#404040]';
            return (
              <div key={log.id} className="flex items-start gap-2">
                <span className="text-[#9CA3AF] shrink-0 tabular-nums">
                  [{log.timestamp}]
                </span>
                <span className={`${colorClass} break-words`}>
                  {log.message}
                </span>
              </div>
            );
          })}
          <div ref={shellEndRef} />
        </div>
      </div>
    </section>
  );
}
