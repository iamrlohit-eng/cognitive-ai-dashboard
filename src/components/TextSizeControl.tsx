import { Minus, Plus } from 'lucide-react';
import {
  TEXT_SIZE_LABELS,
  TEXT_SIZE_ORDER,
  type TextSizePreset,
} from '../utils/ideLayout';

interface TextSizeControlProps {
  value: TextSizePreset;
  onStep: (delta: -1 | 1) => void;
  label: string;
}

export default function TextSizeControl({
  value,
  onStep,
  label,
}: TextSizeControlProps) {
  const idx = TEXT_SIZE_ORDER.indexOf(value);
  const atMin = idx <= 0;
  const atMax = idx >= TEXT_SIZE_ORDER.length - 1;

  return (
    <div
      className="inline-flex items-center rounded-lg border border-[#E5E5E5] bg-white overflow-hidden shrink-0"
      title={`${label} text size (${TEXT_SIZE_LABELS[value]})`}
    >
      <button
        type="button"
        onClick={() => onStep(-1)}
        disabled={atMin}
        aria-label={`Decrease ${label} text size`}
        className="px-1.5 py-1 text-[#525252] hover:bg-[#FAFAFA] hover:text-[#050505] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
      >
        <Minus className="w-2.5 h-2.5" />
      </button>
      <span className="px-1.5 font-mono-terminal text-[10px] font-semibold text-[#525252] border-x border-[#EBEBEB] tabular-nums select-none">
        {TEXT_SIZE_LABELS[value]}
      </span>
      <button
        type="button"
        onClick={() => onStep(1)}
        disabled={atMax}
        aria-label={`Increase ${label} text size`}
        className="px-1.5 py-1 text-[#525252] hover:bg-[#FAFAFA] hover:text-[#050505] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
      >
        <Plus className="w-2.5 h-2.5" />
      </button>
    </div>
  );
}
