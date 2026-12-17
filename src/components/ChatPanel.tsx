import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { VoicePoweredOrb } from '@/components/ui/voice-powered-orb';
import { chat, getHelpChatStatus, helpChat } from '../services/api';
import type { ChatMessage } from '../types';
import {
  formatConfidence,
  formatSourcesList,
  formatTimestamp,
  isUnknownDocumentAnswer,
} from '../utils/formatter';
import {
  getSmallMetaSizeClass,
  getTextSizeClass,
  type TextSizePreset,
} from '../utils/ideLayout';
import HelpChat from './HelpChat';
import TextSizeControl from './TextSizeControl';

interface ChatPanelProps {
  fontSize: TextSizePreset;
  onStepFont: (delta: -1 | 1) => void;
  onBackendStatusChange: (online: boolean) => void;
}

export default function ChatPanel({
  fontSize,
  onStepFont,
  onBackendStatusChange,
}: ChatPanelProps) {
  const textClass = getTextSizeClass(fontSize);
  const metaClass = getSmallMetaSizeClass(fontSize);
  const [mode, setMode] = useState<'main' | 'help'>('main');
  const [mainMessages, setMainMessages] = useState<ChatMessage[]>([]);
  const [helpMessages, setHelpMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [voiceDetected, setVoiceDetected] = useState(false);
  const [groqConfigured, setGroqConfigured] = useState<boolean | null>(null);
  const [groqModel, setGroqModel] = useState<string>('openai/gpt-oss-120b');
  const mainEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (mode === 'main') {
      mainEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else {
      let active = true;
      void getHelpChatStatus().then((status) => {
        if (active) {
          setGroqConfigured(status.configured);
          setGroqModel(status.model);
        }
      });
      return () => {
        active = false;
      };
    }
  }, [mainMessages, mode, isSending]);

  useEffect(() => {
    if (!isVoiceActive) {
      setVoiceDetected(false);
      return;
    }

    const SpeechRecognitionCtor =
      (
        window as unknown as {
          SpeechRecognition?: new () => {
            continuous: boolean;
            interimResults: boolean;
            lang: string;
            onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
            onerror: (() => void) | null;
            start: () => void;
            stop: () => void;
          };
          webkitSpeechRecognition?: new () => {
            continuous: boolean;
            interimResults: boolean;
            lang: string;
            onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
            onerror: (() => void) | null;
            start: () => void;
            stop: () => void;
          };
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => {
            continuous: boolean;
            interimResults: boolean;
            lang: string;
            onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
            onerror: (() => void) | null;
            start: () => void;
            stop: () => void;
          };
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) return;

    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onresult = (event) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      if (transcript.trim()) {
        setInput(transcript.trim());
      }
    };

    recognition.onerror = () => {};

    try {
      recognition.start();
    } catch {
      // Ignore if speech recognition cannot start
    }

    return () => {
      try {
        recognition.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [isVoiceActive]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const question = input.trim();
    if (!question || isSending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
      timestamp: formatTimestamp(),
    };

    setInput('');
    setIsSending(true);

    if (mode === 'main') {
      setMainMessages((prev) => [...prev, userMsg]);
      const res = await chat(question);
      onBackendStatusChange(Boolean(res.ok));

      const aiMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'ai',
        text: res.answer,
        sources: res.sources,
        confidence: res.confidence,
        trustScore: res.trust_score,
        engine: res.engine,
        isUnknown: isUnknownDocumentAnswer(res.answer),
        isOffline: Boolean(res.offline),
        timestamp: formatTimestamp(),
      };
      setMainMessages((prev) => [...prev, aiMsg]);
    } else {
      setHelpMessages((prev) => [...prev, userMsg]);
      const res = await helpChat(question);
      onBackendStatusChange(true);

      const aiMsg: ChatMessage = {
        id: `h-${Date.now()}`,
        role: 'ai',
        text: res.answer,
        provider: res.provider,
        model: res.model,
        isOffline: Boolean(res.offline),
        timestamp: formatTimestamp(),
      };
      setHelpMessages((prev) => [...prev, aiMsg]);
    }

    setIsSending(false);
  };

  return (
    <aside className="w-full lg:w-[var(--chat-w,360px)] shrink-0 border-t lg:border-t-0 lg:border-l border-[#EBEBEB] bg-white flex flex-col min-h-0">
      {/* Header + Mode Toggle + Text Size */}
      <div className="px-3 py-2 border-b border-[#EBEBEB] bg-[#FAFAFA] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-bold tracking-wider text-[#050505] whitespace-nowrap">
            COGNITIVE CHAT
          </h2>
          <TextSizeControl value={fontSize} onStep={onStepFont} label="Chat" />
        </div>
        <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#EFEFEF] border border-[#E5E5E5]">
          <button
            type="button"
            onClick={() => setMode('main')}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'main'
                ? 'bg-white text-[#050505] shadow-xs font-semibold'
                : 'text-[#666666] hover:text-[#050505]'
            }`}
          >
            Main Chat
          </button>
          <button
            type="button"
            onClick={() => setMode('help')}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'help'
                ? 'bg-white text-[#050505] shadow-xs font-semibold'
                : 'text-[#666666] hover:text-[#050505]'
            }`}
          >
            Help Chat
          </button>
        </div>
      </div>

      {/* Voice Powered Orb Strip */}
      <div className="px-3.5 py-2.5 border-b border-[#EBEBEB] bg-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-bold text-[#050505] whitespace-nowrap">
              VOICE ORB
            </span>
            <span
              className={`text-[11px] font-medium truncate ${
                isVoiceActive
                  ? voiceDetected
                    ? 'text-[#047857]'
                    : 'text-[#FF6A00]'
                  : 'text-[#737373]'
              }`}
            >
              {isVoiceActive
                ? voiceDetected
                  ? 'Signal Active'
                  : 'Listening...'
                : 'Standby'}
            </span>
          </div>

          <Button
            type="button"
            onClick={() => setIsVoiceActive((prev) => !prev)}
            variant={isVoiceActive ? 'destructive' : 'outline'}
            size="sm"
            className="h-7 px-2.5 rounded-lg text-[11px] gap-1.5 border-[#E2E2E2]"
          >
            {isVoiceActive ? (
              <>
                <MicOff className="w-3 h-3" />
                <span>Stop Voice</span>
              </>
            ) : (
              <>
                <Mic className="w-3 h-3" />
                <span>Voice Input</span>
              </>
            )}
          </Button>
        </div>

        {isVoiceActive && (
          <div className="mt-2.5 pt-2.5 border-t border-[#EBEBEB] flex items-center gap-3">
            <div className="w-20 h-20 shrink-0 rounded-xl border border-[#EBEBEB] bg-[#141414] overflow-hidden">
              <VoicePoweredOrb
                enableVoiceControl={isVoiceActive}
                hue={24}
                onVoiceDetected={setVoiceDetected}
              />
            </div>
            <p className="text-[11px] text-[#666666] leading-relaxed">
              Speak into your microphone. The WebGL orb tracks live audio energy
              while dictating into the prompt field.
            </p>
          </div>
        )}
      </div>

      {/* Messages Area */}
      {mode === 'help' ? (
        <HelpChat
          messages={helpMessages}
          isSending={isSending}
          groqConfigured={groqConfigured}
          groqModel={groqModel}
          fontSize={fontSize}
        />
      ) : (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#FAFAFA]">
          {mainMessages.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className={`${textClass} font-semibold text-[#262626]`}>
                Grounded Document Retrieval
              </p>
              <p className={`${metaClass} text-[#737373]`}>
                Questions query your scrubbed host documents with Gemini 4 grounded synthesis and anti-hallucination verification.
              </p>
            </div>
          ) : (
            mainMessages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-xl bg-[#171717] ${textClass} text-white ml-5`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1 text-[10px] text-[#A3A3A3]">
                      <span className="font-bold">YOU</span>
                      <span className="tabular-nums">{msg.timestamp}</span>
                    </div>
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                  </div>
                );
              }

              const formattedSources = formatSourcesList(msg.sources);
              const isSecurityBlock =
                msg.text.includes('BLOCKED:') || msg.text.includes('REDACTED -');

              if (msg.isUnknown) {
                return (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] ${textClass} text-[#B45309] mr-2 space-y-1.5`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                      <span>ANTI-HALLUCINATION GATE</span>
                      <span className="tabular-nums">{msg.timestamp}</span>
                    </div>
                    <p className="font-semibold">{msg.text}</p>
                  </div>
                );
              }

              const engineLabel =
                msg.engine === 'gemini-4-hydrogen'
                  ? 'Gemini 4 Flash'
                  : msg.engine === 'hybrid-extractive'
                    ? 'Hybrid BM25'
                    : null;

              return (
                <div
                  key={msg.id}
                  className={`p-3 rounded-xl border ${textClass} mr-2 space-y-2 ${
                    msg.isOffline || isSecurityBlock
                      ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                      : 'border-[#EBEBEB] bg-white text-[#171717] shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] text-[#737373]">
                    <span
                      className={`font-bold ${
                        isSecurityBlock ? 'text-[#B91C1C]' : 'text-[#FF6A00]'
                      }`}
                    >
                      {isSecurityBlock ? 'SECURITY SHIELD' : 'COGNITIVE AI'}
                    </span>
                    <span className="tabular-nums">{msg.timestamp}</span>
                  </div>

                  <p className="whitespace-pre-wrap break-words">
                    {msg.text}
                  </p>

                  {formattedSources.length > 0 && (
                    <div className={`pt-2 border-t border-[#F0F0F0] font-mono-terminal ${metaClass} text-[#047857] space-y-0.5`}>
                      {formattedSources.map((src, idx) => (
                        <div key={idx} className="truncate">
                          {src}
                        </div>
                      ))}
                    </div>
                  )}

                  {(msg.confidence !== undefined ||
                    msg.trustScore !== undefined) && (
                    <div className="pt-1.5 border-t border-[#F0F0F0] flex items-center justify-between gap-2 flex-wrap text-[10px] text-[#666666] tabular-nums">
                      <span>
                        Confidence:{' '}
                        <span className="font-semibold text-[#050505]">
                          {formatConfidence(msg.confidence)}
                        </span>
                      </span>
                      {engineLabel && (
                        <span className="font-mono-terminal text-[#525252]">
                          {engineLabel}
                        </span>
                      )}
                      <span>
                        Trust Score:{' '}
                        <span className="font-semibold text-[#047857]">
                          {formatConfidence(msg.trustScore)}
                        </span>
                      </span>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {isSending && (
            <div className={`p-2.5 rounded-xl border border-[#EBEBEB] bg-white ${textClass} text-[#FF6A00] font-medium`}>
              Running grounded retrieval...
            </div>
          )}
          <div ref={mainEndRef} />
        </div>
      )}

      {/* Input Form */}
      <form
        onSubmit={handleSend}
        className="p-3 border-t border-[#EBEBEB] bg-white flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            mode === 'main'
              ? 'Ask from your documents...'
              : 'Ask Help Chat (no doc access)...'
          }
          className={`flex-1 min-w-0 rounded-xl bg-[#FAFAFA] border border-[#E5E5E5] focus:border-[#FF6A00] outline-none px-3 py-2 ${textClass} text-[#050505] placeholder:text-[#9CA3AF]`}
        />
        <button
          type="submit"
          disabled={isSending || !input.trim()}
          className="stitch-cta-orange inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          <Send className="w-3 h-3" />
          <span>Send</span>
        </button>
      </form>
    </aside>
  );
}
