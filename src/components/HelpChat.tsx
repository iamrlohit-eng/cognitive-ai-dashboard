import { useEffect, useRef } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import type { ChatMessage } from '../types';
import {
  getSmallMetaSizeClass,
  getTextSizeClass,
  type TextSizePreset,
} from '../utils/ideLayout';

interface HelpChatProps {
  messages: ChatMessage[];
  isSending: boolean;
  groqConfigured?: boolean | null;
  groqModel?: string;
  fontSize?: TextSizePreset;
}

export default function HelpChat({
  messages,
  isSending,
  groqConfigured = null,
  groqModel = 'llama-3.1-8b-instant',
  fontSize = 'sm',
}: HelpChatProps) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const textClass = getTextSizeClass(fontSize);
  const metaClass = getSmallMetaSizeClass(fontSize);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#FAFAFA]">
      <div className={`rounded-xl border border-[#EBEBEB] bg-white p-3 ${metaClass} text-[#666666] flex items-start gap-2`}>
        <HelpCircle className="w-4 h-4 text-[#FF6A00] shrink-0 mt-0.5" />
        <span>
          Help Chat assists with dashboard controls, commands, and security
          badges. Zero access to your uploaded host documents.
        </span>
      </div>

      {groqConfigured === false && (
        <div className={`rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 ${metaClass} text-[#92400E] flex items-start gap-2`}>
          <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
          <span>
            <strong className="font-semibold">GROQ_API_KEY not set in Secrets.</strong>{' '}
            Help Chat is using built-in offline guidance instead of live Groq ({groqModel}).
          </span>
        </div>
      )}

      {messages.length === 0 ? (
        <div className={`py-8 text-center ${textClass} text-[#737373]`}>
          Ask about Cognitive AI commands, PII scrubbing, or security architecture.
        </div>
      ) : (
        messages.map((msg) => (
          <div
            key={msg.id}
            className={`p-3 rounded-xl border ${textClass} ${
              msg.role === 'user'
                ? 'border-[#171717] bg-[#171717] text-white ml-5'
                : msg.isOffline
                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] mr-2'
                  : 'border-[#EBEBEB] bg-white text-[#171717] mr-2 shadow-xs'
            }`}
          >
            <div
              className={`flex items-center justify-between gap-2 mb-1 text-[10px] ${
                msg.role === 'user' ? 'text-[#A3A3A3]' : 'text-[#737373]'
              }`}
            >
              <span className="font-bold uppercase">
                {msg.role === 'user'
                  ? 'YOU'
                  : msg.provider === 'groq'
                    ? `GROQ · ${msg.model || groqModel}`
                    : msg.provider === 'groq-guard'
                      ? 'POLICY GUARD'
                      : msg.isOffline
                        ? 'GROQ ERROR'
                        : 'OFFLINE HELP FALLBACK'}
              </span>
              <span className="tabular-nums">{msg.timestamp}</span>
            </div>
            <p className="whitespace-pre-wrap break-words">{msg.text}</p>
          </div>
        ))
      )}

      {isSending && (
        <div className={`p-2.5 rounded-xl border border-[#EBEBEB] bg-white ${textClass} text-[#FF6A00] font-medium`}>
          Querying Help Chat...
        </div>
      )}

      <div ref={endRef} />
    </div>
  );
}
