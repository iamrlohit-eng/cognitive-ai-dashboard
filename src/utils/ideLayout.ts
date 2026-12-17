export type TextSizePreset = 'xs' | 'sm' | 'base' | 'lg' | 'xl';

export const TEXT_SIZE_ORDER: TextSizePreset[] = ['xs', 'sm', 'base', 'lg', 'xl'];

export const TEXT_SIZE_LABELS: Record<TextSizePreset, string> = {
  xs: '11px',
  sm: '12px',
  base: '14px',
  lg: '16px',
  xl: '18px',
};

const TEXT_SIZE_CLASSES: Record<TextSizePreset, string> = {
  xs: 'text-[11px] leading-4',
  sm: 'text-xs leading-5',
  base: 'text-sm leading-6',
  lg: 'text-base leading-7',
  xl: 'text-lg leading-8',
};

const META_SIZE_CLASSES: Record<TextSizePreset, string> = {
  xs: 'text-[10px] leading-3.5',
  sm: 'text-[11px] leading-4',
  base: 'text-xs leading-5',
  lg: 'text-sm leading-5',
  xl: 'text-base leading-6',
};

export function getTextSizeClass(preset: TextSizePreset): string {
  return TEXT_SIZE_CLASSES[preset] ?? TEXT_SIZE_CLASSES.sm;
}

export function getSmallMetaSizeClass(preset: TextSizePreset): string {
  return META_SIZE_CLASSES[preset] ?? META_SIZE_CLASSES.sm;
}

export function stepFontPreset(
  current: TextSizePreset,
  delta: -1 | 1
): TextSizePreset {
  const idx = TEXT_SIZE_ORDER.indexOf(current);
  const safeIdx = idx === -1 ? 1 : idx;
  const nextIdx = Math.max(0, Math.min(TEXT_SIZE_ORDER.length - 1, safeIdx + delta));
  return TEXT_SIZE_ORDER[nextIdx];
}

export interface IdeLayoutPreferences {
  filesWidth: number;
  chatWidth: number;
  shellHeight: number;
  terminalHeight: number;
  filesFont: TextSizePreset;
  editorFont: TextSizePreset;
  chatFont: TextSizePreset;
  terminalFont: TextSizePreset;
}

export const DEFAULT_IDE_LAYOUT: IdeLayoutPreferences = {
  filesWidth: 260,
  chatWidth: 360,
  shellHeight: 120,
  terminalHeight: 156,
  filesFont: 'sm',
  editorFont: 'sm',
  chatFont: 'sm',
  terminalFont: 'sm',
};

const STORAGE_KEY = 'cognitive_ai_ide_layout_v1';

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function validFont(value: unknown, fallback: TextSizePreset): TextSizePreset {
  if (typeof value === 'string' && TEXT_SIZE_ORDER.includes(value as TextSizePreset)) {
    return value as TextSizePreset;
  }
  return fallback;
}

export function loadIdeLayout(): IdeLayoutPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_IDE_LAYOUT };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_IDE_LAYOUT };
    const parsed = JSON.parse(raw) as Partial<IdeLayoutPreferences>;
    return {
      filesWidth: clampNumber(parsed.filesWidth, 180, 460, DEFAULT_IDE_LAYOUT.filesWidth),
      chatWidth: clampNumber(parsed.chatWidth, 280, 580, DEFAULT_IDE_LAYOUT.chatWidth),
      shellHeight: clampNumber(parsed.shellHeight, 72, 320, DEFAULT_IDE_LAYOUT.shellHeight),
      terminalHeight: clampNumber(parsed.terminalHeight, 96, 420, DEFAULT_IDE_LAYOUT.terminalHeight),
      filesFont: validFont(parsed.filesFont, DEFAULT_IDE_LAYOUT.filesFont),
      editorFont: validFont(parsed.editorFont, DEFAULT_IDE_LAYOUT.editorFont),
      chatFont: validFont(parsed.chatFont, DEFAULT_IDE_LAYOUT.chatFont),
      terminalFont: validFont(parsed.terminalFont, DEFAULT_IDE_LAYOUT.terminalFont),
    };
  } catch {
    return { ...DEFAULT_IDE_LAYOUT };
  }
}

export function saveIdeLayout(prefs: IdeLayoutPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}
