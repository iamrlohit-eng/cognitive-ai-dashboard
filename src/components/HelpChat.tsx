import { useEffect, useRef } from 'react';
import { HelpCircle } from 'lucide-react';
import type { ChatMessage } from '../types';

interface HelpChatProps {
  messages: ChatMessage[];
  isSending: boolean;
}

export default function HelpChat({ messages, isSending }: HelpChatProps) {
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#FAFAFA]">
      <div className="rounded-xl border border-[#EBEBEB] bg-white p-3 text-[11px] text-[#666666] flex items-start gap-2">
        <HelpCircle className="w-4 h-4 text-[#FF6A00] shrink-0 mt-0.5" />
        <span>
          Help Chat assists with dashboard controls, commands, and security
          badges. Zero access to your uploaded host documents.
        </span>
      </div>

      {messages.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#737373]">
          Ask about Cognitive AI commands, PII scrubbing, or security architecture.
        </div>
      ) : (
        messages.map((msg) => (
          <div
            key={msg.id}
            className={`p-3 rounded-xl border text-xs leading-relaxed ${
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
                    ? `HELP ASSISTANT · GROQ`
                    : 'HELP ASSISTANT'}
              </span>
              <span className="tabular-nums">{msg.timestamp}</span>
            </div>
            <p className="whitespace-pre-wrap break-words">{msg.text}</p>
          </div>
        ))
      )}

      {isSending && (
        <div className="p-2.5 rounded-xl border border-[#EBEBEB] bg-white text-xs text-[#FF6A00] font-medium">
          Querying Help Chat...
        </div>
      )}

      <div ref={endRef} />
    </div>
  );
}
