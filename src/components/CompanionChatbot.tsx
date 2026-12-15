import { useEffect, useRef, useState } from 'react';
import { Send, Trash2, X } from 'lucide-react';
import CompanionRobot from '@/components/ui/companion-robot';
import { chat, getHelpChatStatus, helpChat, type HelpChatStatus } from '../services/api';
import type { ChatMessage } from '../types';
import {
  formatConfidence,
  formatSourcesList,
  formatTimestamp,
} from '../utils/formatter';

interface CompanionChatbotProps {
  stage: 'title' | 'landing' | 'gate' | 'workspace';
  backendOnline: boolean;
  onBackendStatusChange: (online: boolean) => void;
}

const QUICK_PROMPTS = [
  'How does PII scrubbing work?',
  'What do [CLEARED], [PII RISK], and [SECRETS] mean?',
  'What terminal commands are supported?',
];

export default function CompanionChatbot({
  stage,
  backendOnline,
  onBackendStatusChange,
}: CompanionChatbotProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<'help' | 'docs'>('help');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [helpStatus, setHelpStatus] = useState<HelpChatStatus | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const _currentStage = stage;
  void _currentStage;

  useEffect(() => {
    if (!isOpen) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen, isSending]);

  useEffect(() => {
    if (!isOpen || mode !== 'help') return;
    let active = true;
    void getHelpChatStatus().then((status) => {
      if (active) setHelpStatus(status);
    });
    return () => {
      active = false;
    };
  }, [isOpen, mode]);

  const sendQuestion = async (rawText: string) => {
    const question = rawText.trim();
    if (!question || isSending) return;

    const userMsg: ChatMessage = {
      id: `cb-u-${Date.now()}`,
      role: 'user',
      text: question,
      timestamp: formatTimestamp(),
    };

    setInput('');
    setIsSending(true);
    setMessages((prev) => [...prev, userMsg]);

    const res =
      mode === 'docs' ? await chat(question) : await helpChat(question);
    if (mode === 'docs') {
      onBackendStatusChange(Boolean(res.ok));
    }

    const aiMsg: ChatMessage = {
      id: `cb-a-${Date.now()}`,
      role: 'ai',
      text: res.answer,
      sources: res.sources,
      confidence: res.confidence,
      trustScore: res.trust_score,
      provider: res.provider,
      model: res.model,
      isOffline: Boolean(res.offline),
      timestamp: formatTimestamp(),
    };

    setMessages((prev) => [...prev, aiMsg]);
    setIsSending(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const statusText =
    mode === 'help'
      ? helpStatus?.configured
        ? `GROQ LIVE · ${helpStatus.model}`
        : helpStatus
          ? 'GROQ_API_KEY NOT SET · FALLBACK MODE'
          : 'CHECKING GROQ STATUS...'
      : backendOnline
        ? 'RAG ENGINE · ONLINE'
        : 'RAG ENGINE · LOCAL FALLBACK';

  const statusColorClass =
    mode === 'help'
      ? helpStatus?.configured
        ? 'text-[#059669]'
        : 'text-[#B45309]'
      : backendOnline
        ? 'text-[#059669]'
        : 'text-[#B45309]';

  return (
    <div className="fixed bottom-3 right-3 sm:bottom-5 sm:right-5 z-[70] flex flex-col items-end gap-2.5 pointer-events-none">
      {/* Expandable AI Chatbot Drawer */}
      {isOpen && (
        <section
          aria-label="Cognitive AI Companion Chatbot"
          className="pointer-events-auto w-[calc(100vw-1.5rem)] sm:w-[370px] h-[440px] max-h-[calc(100vh-9.5rem)] flex flex-col overflow-hidden border transition-colors rounded-[20px] bg-white border-[#EBEBEB] text-[#050505] shadow-[0_24px_60px_-16px_rgba(0,0,0,0.2)]"
        >
          {/* Drawer Header */}
          <div className="px-4 py-3 border-b border-[#EBEBEB] bg-[#FAFAFA] flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="text-xs font-bold tracking-tight truncate">
                Cognitive AI Assistant
              </div>
              <div
                className={`text-[11px] tabular-nums truncate font-medium ${statusColorClass}`}
              >
                {statusText}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  aria-label="Clear conversation"
                  title="Clear conversation"
                  className="p-1.5 rounded-lg transition-colors cursor-pointer text-[#666666] hover:text-[#050505] hover:bg-[#EFEFEF]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close AI chatbot"
                className="p-1.5 rounded-lg transition-colors cursor-pointer text-[#666666] hover:text-[#050505] hover:bg-[#EFEFEF]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mode Toggle */}
          <div className="px-3 py-2 border-b border-[#EBEBEB] bg-white flex items-center justify-between gap-2 shrink-0">
            <div
              role="tablist"
              aria-label="Chatbot Endpoint Mode"
              className="inline-flex items-center gap-1 p-0.5 rounded-lg border bg-[#F4F4F5] border-[#EBEBEB]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'help'}
                onClick={() => setMode('help')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'help'
                    ? 'bg-white text-[#050505] shadow-xs'
                    : 'text-[#666666] hover:text-[#050505]'
                }`}
              >
                Help Chat
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'docs'}
                onClick={() => setMode('docs')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'docs'
                    ? 'bg-white text-[#050505] shadow-xs'
                    : 'text-[#666666] hover:text-[#050505]'
                }`}
              >
                Document RAG
              </button>
            </div>

            <span className="text-[10px] whitespace-nowrap text-[#737373]">
              {mode === 'help' ? '/api/help-chat' : '/api/chat'}
            </span>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#FAFAFA]">
            {mode === 'help' && helpStatus && !helpStatus.configured && (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-2.5 text-[11px] text-[#92400E] leading-relaxed">
                <strong className="font-semibold">GROQ_API_KEY not configured:</strong>{' '}
                Add <code className="font-mono-terminal">GROQ_API_KEY</code> in AI Studio Secrets for live Groq replies. Offline help is active meanwhile.
              </div>
            )}
            {messages.length === 0 ? (
              <div className="space-y-3 py-2">
                <p className="text-xs leading-relaxed text-[#666666]">
                  {mode === 'help'
                    ? 'Ask about PII scrubbing, loopback security, or workspace workflows. Isolated from your host files.'
                    : 'Query scrubbed host documents with grounded source citations.'}
                </p>

                <div className="space-y-1.5">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendQuestion(prompt)}
                      className="w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer bg-white border-[#EBEBEB] text-[#262626] hover:border-[#FF6A00]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const sources = formatSourcesList(msg.sources);

                return (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-xl border text-xs leading-relaxed space-y-1.5 ${
                      isUser
                        ? 'ml-6 bg-[#171717] border-[#171717] text-white'
                        : msg.isOffline
                          ? 'mr-3 bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                          : 'mr-3 bg-white border-[#EBEBEB] text-[#262626]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] opacity-75">
                      <span className="font-semibold">
                        {isUser
                          ? 'You'
                          : mode === 'docs'
                            ? 'Cognitive AI (RAG)'
                            : msg.provider === 'groq'
                              ? `Groq · ${msg.model || 'llama-3.1-8b-instant'}`
                              : msg.provider === 'groq-guard'
                                ? 'Policy Guard'
                                : msg.isOffline
                                  ? 'Groq Error'
                                  : 'Offline Help Fallback'}
                      </span>
                      <span className="tabular-nums">{msg.timestamp}</span>
                    </div>

                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>

                    {sources.length > 0 && (
                      <div className="pt-1.5 border-t border-[#EBEBEB] text-[#059669] text-[11px] space-y-0.5">
                        {sources.map((src, idx) => (
                          <div key={idx} className="truncate">
                            {src}
                          </div>
                        ))}
                      </div>
                    )}

                    {(msg.confidence !== undefined ||
                      msg.trustScore !== undefined) && (
                      <div className="pt-1.5 border-t border-[#EBEBEB] text-[#666666] flex items-center justify-between gap-2 text-[10px] tabular-nums">
                        <span>
                          {mode === 'docs' ? 'Confidence' : 'Engine'}:{' '}
                          {formatConfidence(msg.confidence)}
                        </span>
                        <span>
                          {mode === 'docs' ? 'Trust' : 'Model'}:{' '}
                          {formatConfidence(msg.trustScore)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {isSending && (
              <div className="p-2.5 rounded-xl border text-xs bg-white border-[#EBEBEB] text-[#FF6A00]">
                Querying {mode === 'docs' ? 'grounded RAG' : 'Help Chat'}...
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Input Form */}
          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-[#EBEBEB] bg-white flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                mode === 'help'
                  ? 'Ask Cognitive AI...'
                  : 'Ask from session docs...'
              }
              className="flex-1 min-w-0 px-3 py-2 rounded-lg border text-xs outline-none transition-colors bg-[#FAFAFA] border-[#E2E2E2] text-[#050505] placeholder:text-[#888888] focus:border-[#FF6A00]"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              aria-label="Send message"
              className="inline-flex items-center justify-center px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 stitch-cta-orange text-white"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </section>
      )}

      {/* Floating 3D CompanionRobot Trigger (Visible on Every Page) */}
      <div className="pointer-events-auto flex flex-col items-center">
        <CompanionRobot
          size={92}
          turn={-20}
          openOn="hover"
          open={isOpen}
          onOpenChange={setIsOpen}
          ledColor="#ff6a00"
          screenTitle="COGNITIVE"
          screenTagline="AI CHAT"
          label={isOpen ? 'Close Cognitive AI chatbot' : 'Open Cognitive AI chatbot'}
          className="drop-shadow-[0_12px_24px_rgba(0,0,0,0.28)]"
        />
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="-mt-2 px-2.5 py-1 rounded-lg text-[10px] font-semibold tracking-wide border transition-colors cursor-pointer whitespace-nowrap shadow-sm bg-white border-[#E2E2E2] text-[#050505] hover:border-[#FF6A00]"
        >
          {isOpen ? 'Hide AI Chat' : 'Ask AI'}
        </button>
      </div>
    </div>
  );
}
