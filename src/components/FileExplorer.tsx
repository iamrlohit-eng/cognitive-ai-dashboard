import { useRef, useState } from 'react';
import { AlertTriangle, FileCode, FileText, Plus, Search, Upload, X } from 'lucide-react';
import type { HostFile } from '../types';
import { getBadge } from '../utils/badges';
import {
  getSmallMetaSizeClass,
  getTextSizeClass,
  type TextSizePreset,
} from '../utils/ideLayout';
import TextSizeControl from './TextSizeControl';

interface FileExplorerProps {
  files: HostFile[];
  selectedFileId: string | null;
  isUploading: boolean;
  uploadError?: string | null;
  fontSize: TextSizePreset;
  onStepFont: (delta: -1 | 1) => void;
  onDismissError?: () => void;
  onSelectFile: (file: HostFile) => void;
  onUploadFiles: (fileList: FileList) => void;
}

export default function FileExplorer({
  files,
  selectedFileId,
  isUploading,
  uploadError,
  fontSize,
  onStepFont,
  onDismissError,
  onSelectFile,
  onUploadFiles,
}: FileExplorerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const textClass = getTextSizeClass(fontSize);
  const metaClass = getSmallMetaSizeClass(fontSize);

  const filteredFiles = files.filter((f) =>
    f.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onUploadFiles(e.target.files);
      e.target.value = '';
    }
  };

  const isCodeFile = (filename: string) =>
    /\.(py|js|jsx|ts|tsx|json|yaml|yml|sh|sql|env|html|css)$/i.test(filename);

  return (
    <aside className="w-full lg:w-[var(--files-w,260px)] shrink-0 border-b lg:border-b-0 lg:border-r border-[#EBEBEB] bg-white flex flex-col min-h-0">
      {/* Header */}
      <div className="px-3 py-2 border-b border-[#EBEBEB] bg-[#FAFAFA] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs font-bold tracking-wider text-[#050505] whitespace-nowrap">
            HOST FILES
          </h2>
          <span className="font-mono-terminal text-[11px] font-semibold text-[#666666] tabular-nums">
            {files.length}
          </span>
        </div>
        <TextSizeControl value={fontSize} onStep={onStepFont} label="Host Files" />
      </div>

      {/* Upload & Search */}
      <div className="p-3 border-b border-[#EBEBEB] space-y-2.5 bg-white">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload host files"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="stitch-cta-orange w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-white transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isUploading ? 'Extracting & Scanning...' : 'Upload File'}</span>
        </button>

        {uploadError && (
          <div
            role="alert"
            className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-2 text-[11px] text-[#B91C1C] flex items-start gap-2"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="font-bold leading-tight">
                {uploadError.toLowerCase().includes('pdf')
                  ? 'PDF Parse Error'
                  : 'File Upload Error'}
              </div>
              <div className="text-[10px] text-[#991B1B] mt-0.5 break-words">
                {uploadError}
              </div>
            </div>
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                className="text-[#991B1B] hover:text-[#7F1D1D] cursor-pointer shrink-0"
                aria-label="Dismiss upload error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#888888] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter files..."
            className={`w-full rounded-xl bg-[#FAFAFA] border border-[#E5E5E5] focus:border-[#FF6A00] outline-none pl-8 pr-2.5 py-1.5 ${textClass} text-[#050505] placeholder:text-[#9CA3AF]`}
          />
        </div>
      </div>

      {/* File List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {filteredFiles.length === 0 ? (
          <div className={`p-4 text-center ${textClass} text-[#666666] space-y-2`}>
            <Upload className="w-5 h-5 mx-auto text-[#A3A3A3]" />
            <p className="font-medium text-[#262626]">
              {files.length === 0
                ? 'No host documents uploaded.'
                : 'No matching files.'}
            </p>
            <p className={`${metaClass} text-[#737373]`}>
              Upload any file (.pdf, .docx, .pptx, .xlsx, .png/.jpg, .txt, .csv, .json, code) to extract and scrub.
            </p>
          </div>
        ) : (
          filteredFiles.map((file) => {
            const badge = getBadge(file.piiCount, file.secretCount);
            const isSelected = file.id === selectedFileId;
            const FileIcon = isCodeFile(file.name) ? FileCode : FileText;

            return (
              <button
                key={file.id}
                type="button"
                onClick={() => onSelectFile(file)}
                className={`w-full text-left px-3 py-2.5 rounded-xl border transition-colors cursor-pointer block ${
                  isSelected
                    ? 'bg-[#FFF7ED] border-[#FF6A00]'
                    : 'bg-white border-[#EBEBEB] hover:border-[#D4D4D4] hover:bg-[#FAFAFA]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 mb-1.5">
                  <FileIcon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSelected ? 'text-[#FF6A00]' : 'text-[#737373]'
                    }`}
                  />
                  <span className={`${textClass} font-semibold text-[#050505] truncate`}>
                    {file.name}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span
                    className={`px-1.5 py-0.5 rounded-md border font-mono-terminal font-bold whitespace-nowrap ${badge.borderClass} ${badge.textClass} ${badge.bgClass}`}
                  >
                    [{badge.label}]
                  </span>
                  <span className="font-mono-terminal text-[#737373] tabular-nums truncate">
                    {file.shortHash}
                  </span>
                </div>

                <div className={`mt-1.5 pt-1.5 border-t border-[#F4F4F5] font-mono-terminal ${metaClass} text-[#525252] tabular-nums truncate`}>
                  Pages: {file.pagesCount ?? 1} | Chunks: {file.chunksCount} | Status: {file.status ?? 'EXTRACTED'}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
