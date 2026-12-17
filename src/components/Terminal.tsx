import { useEffect, useRef, useState } from 'react';
import { Terminal as TerminalIcon } from 'lucide-react';
import type { TerminalLogEntry } from '../types';
import { getTextSizeClass, type TextSizePreset } from '../utils/ideLayout';
import TextSizeControl from './TextSizeControl';

interface TerminalProps {
  logs: TerminalLogEntry[];
  fontSize: TextSizePreset;
  onStepFont: (delta: -1 | 1) => void;
  onExecuteCommand: (command: string) => Promise<void>;
}

const QUICK_COMMANDS = ['/scan', '/status', '/purge', '/help'];

export default function Terminal({
  logs,
  fontSize,
  onStepFont,
  onExecuteCommand,
}: TerminalProps) {
  const [cmd, setCmd] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [isRunning, setIsRunning] = useState(false);
  const logsEndRef = useRef<HTMLDivElement | null>(null);
  const textClass = getTextSizeClass(fontSize);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const runCommand = async (rawCommand: string) => {
    const trimmed = rawCommand.trim();
    if (!trimmed || isRunning) return;

    setIsRunning(true);
    setHistory((prev) => [trimmed, ...prev.slice(0, 29)]);
    setHistoryIndex(-1);
    setCmd('');

    await onExecuteCommand(trimmed);
    setIsRunning(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runCommand(cmd);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length > 0) {
        const nextIdx = Math.min(historyIndex + 1, history.length - 1);
        setHistoryIndex(nextIdx);
        setCmd(history[nextIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIndex > 0) {
        const nextIdx = historyIndex - 1;
        setHistoryIndex(nextIdx);
        setCmd(history[nextIdx]);
      } else {
        setHistoryIndex(-1);
        setCmd('');
      }
    }
  };

  return (
    <section className="h-[var(--terminal-h,156px)] shrink-0 bg-white flex flex-col">
      {/* Header */}
      <div className="px-3.5 py-1.5 border-b border-[#EBEBEB] bg-[#FAFAFA] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TerminalIcon className="w-3.5 h-3.5 text-[#FF6A00]" />
          <h3 className="text-[11px] font-bold tracking-wider text-[#050505]">
            TERMINAL
          </h3>
          <TextSizeControl value={fontSize} onStep={onStepFont} label="Terminal" />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto">
          {QUICK_COMMANDS.map((quick) => (
            <button
              key={quick}
              type="button"
              onClick={() => runCommand(quick)}
              className="px-2 py-0.5 rounded-md font-mono-terminal text-[10px] font-medium border border-[#E5E5E5] text-[#525252] bg-white hover:border-[#FF6A00] hover:text-[#FF6A00] transition-colors cursor-pointer whitespace-nowrap"
            >
              {quick}
            </button>
          ))}
        </div>
      </div>

      {/* Output Logs */}
      <div className={`flex-1 overflow-y-auto px-3.5 py-1.5 space-y-0.5 font-mono-terminal ${textClass} bg-[#FAFAFA]`}>
        {logs.map((entry) => {
          const textColor =
            entry.type === 'error'
              ? 'text-[#B91C1C]'
              : entry.type === 'warning'
                ? 'text-[#B45309]'
                : entry.type === 'command'
                  ? 'text-[#050505] font-semibold'
                  : 'text-[#047857]';

          return (
            <div key={entry.id} className={`${textColor} break-words`}>
              <span className="text-[#9CA3AF] mr-2 tabular-nums">
                [{entry.timestamp}]
              </span>
              <span>{entry.text}</span>
            </div>
          );
        })}
        <div ref={logsEndRef} />
      </div>

      {/* Prompt Input */}
      <div className="border-t border-[#EBEBEB] px-3.5 py-1.5 flex items-center gap-2 bg-white">
        <span className={`font-mono-terminal ${textClass} font-bold text-[#FF6A00] select-none`}>
          &gt;
        </span>
        <input
          type="text"
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isRunning}
          placeholder="/scan, /status, /purge, /help"
          className={`flex-1 font-mono-terminal bg-transparent ${textClass} text-[#050505] placeholder:text-[#9CA3AF] outline-none`}
        />
      </div>
    </section>
  );
}
