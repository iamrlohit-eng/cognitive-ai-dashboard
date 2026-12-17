import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const SUPPORTED_TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'json',
  'jsonl',
  'ndjson',
  'csv',
  'tsv',
  'log',
  'py',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'yaml',
  'yml',
  'sql',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'bat',
  'cmd',
  'env',
  'ini',
  'cfg',
  'conf',
  'toml',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'xml',
  'svg',
  'c',
  'cc',
  'cpp',
  'h',
  'hpp',
  'cs',
  'java',
  'kt',
  'kts',
  'go',
  'rs',
  'rb',
  'php',
  'swift',
  'r',
  'tex',
  'properties',
  'gitignore',
  'dockerignore',
  'eml',
  'ics',
  'vcf',
]);

const IMAGE_MIME_MAP: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  avif: 'image/avif',
  heic: 'image/heic',
  ico: 'image/x-icon',
};

const AUDIO_MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

const VIDEO_MIME_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
};

export interface ExtractedFileResult {
  text: string;
  pagesCount: number;
  isPdf: boolean;
  status: 'EXTRACTED';
}

export function containsRawPdfMarkers(text: string): boolean {
  return (
    /%PDF-\d/i.test(text) ||
    /\b\d+\s+\d+\s+obj\b/.test(text) ||
    /\bendobj\b/.test(text) ||
    /\/FlateDecode\b/.test(text)
  );
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

async function requestServerMultimodalExtract(
  filename: string,
  mimeType: string,
  buffer: ArrayBuffer
): Promise<{ ok: boolean; text?: string; error?: string }> {
  // Server JSON limit is 50MB; base64 expands ~33%, so cap raw binary around 32MB
  if (buffer.byteLength > 32 * 1024 * 1024) {
    return {
      ok: false,
      error: 'File exceeds the 32 MB multimodal OCR upload limit.',
    };
  }
  try {
    const dataBase64 = arrayBufferToBase64(buffer);
    const res = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, mimeType, dataBase64 }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      text?: string;
      error?: string;
    };
    if (res.ok && data.ok && typeof data.text === 'string' && data.text.trim()) {
      return { ok: true, text: data.text.trim() };
    }
    return {
      ok: false,
      error: data.error || `Server extraction failed (HTTP ${res.status}).`,
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach /api/extract for multimodal OCR.',
    };
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
}

function xmlToCleanText(xml: string, blockTagsPattern: RegExp): string {
  const withBreaks = xml
    .replace(/<w:tab\b[^>]*\/>/gi, '\t')
    .replace(/<w:br\b[^>]*\/>/gi, '\n')
    .replace(/<a:br\b[^>]*\/>/gi, '\n')
    .replace(/<text:line-break\b[^>]*\/>/gi, '\n')
    .replace(/<text:tab\b[^>]*\/>/gi, '\t')
    .replace(blockTagsPattern, '\n');

  const stripped = withBreaks.replace(/<[^>]+>/g, '');
  return decodeXmlEntities(stripped)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function numericSuffix(path: string): number {
  const match = path.match(/(\d+)\.xml$/i);
  return match ? Number(match[1]) : 0;
}

async function extractZipMediaFallback(
  zip: JSZip,
  mediaPrefix: RegExp,
  label: string
): Promise<string> {
  const mediaFiles = Object.keys(zip.files)
    .filter((name) => mediaPrefix.test(name) && /\.(png|jpe?g|webp|gif|bmp)$/i.test(name))
    .sort()
    .slice(0, 8);

  const ocrSections: string[] = [];
  for (const mediaPath of mediaFiles) {
    const entry = zip.file(mediaPath);
    if (!entry) continue;
    const ext = mediaPath.split('.').pop()?.toLowerCase() || 'png';
    const mimeType = IMAGE_MIME_MAP[ext] || 'image/png';
    const buf = await entry.async('arraybuffer');
    const ocr = await requestServerMultimodalExtract(mediaPath, mimeType, buf);
    if (ocr.ok && ocr.text) {
      ocrSections.push(`--- ${mediaPath} ---\n${ocr.text}`);
    }
  }

  if (ocrSections.length > 0) {
    return ocrSections.join('\n\n').trim();
  }
  if (mediaFiles.length > 0) {
    return `[${label} contains ${mediaFiles.length} embedded image(s): ${mediaFiles.join(', ')}]\nNo selectable text layers found.`;
  }
  return '';
}

async function extractDocx(buffer: ArrayBuffer): Promise<ExtractedFileResult> {
  const zip = await JSZip.loadAsync(buffer);
  const sections: string[] = [];

  const mainDoc = zip.file('word/document.xml');
  if (mainDoc) {
    const xml = await mainDoc.async('string');
    const text = xmlToCleanText(xml, /<\/(?:w:p|w:tr|w:tbl)>/gi);
    if (text) sections.push(text);
  }

  const extraNames = Object.keys(zip.files)
    .filter((name) => /^word\/(header|footer)\d*\.xml$/i.test(name))
    .sort();
  for (const name of extraNames) {
    const xml = await zip.file(name)!.async('string');
    const text = xmlToCleanText(xml, /<\/(?:w:p|w:tr)>/gi);
    if (text) sections.push(text);
  }

  let combined = sections.join('\n\n').trim();
  if (!combined) {
    combined = await extractZipMediaFallback(zip, /^word\/media\//i, 'DOCX document');
  }
  if (!combined) {
    throw new Error('DOCX document contains no readable text.');
  }
  return {
    text: combined,
    pagesCount: Math.max(1, Math.ceil(combined.length / 2800)),
    isPdf: false,
    status: 'EXTRACTED',
  };
}

async function extractPptx(buffer: ArrayBuffer): Promise<ExtractedFileResult> {
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => numericSuffix(a) - numericSuffix(b));

  const sections: string[] = [];
  for (let idx = 0; idx < slideNames.length; idx++) {
    const slideName = slideNames[idx];
    const xml = await zip.file(slideName)!.async('string');
    const slideText = xmlToCleanText(xml, /<\/(?:a:p|p:sp)>/gi);

    const notePath = `ppt/notesSlides/notesSlide${numericSuffix(slideName)}.xml`;
    let notesText = '';
    if (zip.file(notePath)) {
      const noteXml = await zip.file(notePath)!.async('string');
      notesText = xmlToCleanText(noteXml, /<\/a:p>/gi);
    }

    const parts = [`--- Slide ${idx + 1} ---`];
    if (slideText) parts.push(slideText);
    if (notesText) parts.push(`[Notes] ${notesText}`);
    if (slideText || notesText) {
      sections.push(parts.join('\n'));
    }
  }

  let combined = sections.join('\n\n').trim();
  if (!combined) {
    combined = await extractZipMediaFallback(zip, /^ppt\/media\//i, 'PPTX presentation');
  }
  if (!combined) {
    throw new Error('PPTX presentation contains no readable text.');
  }
  return {
    text: combined,
    pagesCount: Math.max(1, slideNames.length),
    isPdf: false,
    status: 'EXTRACTED',
  };
}

async function extractXlsx(buffer: ArrayBuffer): Promise<ExtractedFileResult> {
  const zip = await JSZip.loadAsync(buffer);
  const sharedStrings: string[] = [];

  const sharedFile = zip.file('xl/sharedStrings.xml');
  if (sharedFile) {
    const sharedXml = await sharedFile.async('string');
    const parser = new DOMParser();
    const doc = parser.parseFromString(sharedXml, 'application/xml');
    const siNodes = Array.from(doc.getElementsByTagNameNS('*', 'si'));
    for (const si of siNodes) {
      sharedStrings.push((si.textContent || '').trim());
    }
  }

  const sheetNames = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => numericSuffix(a) - numericSuffix(b));

  const sections: string[] = [];
  const parser = new DOMParser();

  for (let i = 0; i < sheetNames.length; i++) {
    const sheetXml = await zip.file(sheetNames[i])!.async('string');
    const doc = parser.parseFromString(sheetXml, 'application/xml');
    const rows = Array.from(doc.getElementsByTagNameNS('*', 'row'));
    const rowLines: string[] = [];

    for (const row of rows) {
      const cells = Array.from(row.getElementsByTagNameNS('*', 'c'));
      const values: string[] = [];
      for (const cell of cells) {
        const type = cell.getAttribute('t');
        const vNode = cell.getElementsByTagNameNS('*', 'v')[0];
        const isNode = cell.getElementsByTagNameNS('*', 'is')[0];
        if (type === 's' && vNode?.textContent) {
          const idx = Number(vNode.textContent);
          values.push(sharedStrings[idx] ?? '');
        } else if (type === 'inlineStr' && isNode) {
          values.push((isNode.textContent || '').trim());
        } else if (vNode?.textContent) {
          values.push(vNode.textContent.trim());
        }
      }
      const line = values.filter(Boolean).join(' | ');
      if (line) rowLines.push(line);
    }

    if (rowLines.length > 0) {
      sections.push(`--- Sheet ${i + 1} ---\n${rowLines.join('\n')}`);
    }
  }

  const combined = sections.join('\n\n').trim();
  if (!combined) {
    throw new Error('XLSX workbook contains no readable cells.');
  }
  return {
    text: combined,
    pagesCount: Math.max(1, sheetNames.length),
    isPdf: false,
    status: 'EXTRACTED',
  };
}

async function extractOpenDocument(
  buffer: ArrayBuffer
): Promise<ExtractedFileResult> {
  const zip = await JSZip.loadAsync(buffer);
  const contentFile = zip.file('content.xml');
  if (!contentFile) {
    throw new Error('OpenDocument archive missing content.xml.');
  }
  const xml = await contentFile.async('string');
  const text = xmlToCleanText(
    xml,
    /<\/(?:text:p|text:h|table:table-row|draw:page)>/gi
  );
  if (!text) {
    throw new Error('OpenDocument file contains no readable text.');
  }
  return {
    text,
    pagesCount: Math.max(1, Math.ceil(text.length / 2800)),
    isPdf: false,
    status: 'EXTRACTED',
  };
}

async function extractEpub(buffer: ArrayBuffer): Promise<ExtractedFileResult> {
  const zip = await JSZip.loadAsync(buffer);
  const htmlFiles = Object.keys(zip.files)
    .filter((name) => /\.(xhtml|html|htm)$/i.test(name))
    .sort();

  const sections: string[] = [];
  for (const name of htmlFiles) {
    const html = await zip.file(name)!.async('string');
    const clean = xmlToCleanText(html, /<\/(?:p|div|h1|h2|h3|h4|h5|h6|li|tr)>/gi);
    if (clean) sections.push(clean);
  }
  const combined = sections.join('\n\n').trim();
  if (!combined) {
    throw new Error('EPUB archive contains no readable text.');
  }
  return {
    text: combined,
    pagesCount: Math.max(1, htmlFiles.length),
    isPdf: false,
    status: 'EXTRACTED',
  };
}

async function extractZipArchive(
  buffer: ArrayBuffer,
  filename: string
): Promise<ExtractedFileResult> {
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  const sections: string[] = [`Archive: ${filename} (${entries.length} files)`];

  let extractedCount = 0;
  for (const entry of entries) {
    if (extractedCount >= 25) break;
    const ext = entry.name.includes('.')
      ? entry.name.split('.').pop()?.toLowerCase() || ''
      : '';
    if (SUPPORTED_TEXT_EXTENSIONS.has(ext)) {
      const content = await entry.async('string');
      if (content.trim()) {
        sections.push(`--- ${entry.name} ---\n${content.slice(0, 8000)}`);
        extractedCount++;
      }
    }
  }

  if (extractedCount === 0) {
    sections.push(
      'Contents:\n' + entries.slice(0, 100).map((e) => `• ${e.name}`).join('\n')
    );
  }

  return {
    text: sections.join('\n\n').trim(),
    pagesCount: Math.max(1, entries.length),
    isPdf: false,
    status: 'EXTRACTED',
  };
}

function stripRtf(rtf: string): string {
  return rtf
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\tab/g, '\t')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/\{\\[^{}]+\}/g, '')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function looksLikePlainText(buffer: ArrayBuffer): boolean {
  const sample = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 16384));
  if (sample.length === 0) return false;
  let printable = 0;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b === 0) return false;
    if (
      b === 9 ||
      b === 10 ||
      b === 13 ||
      (b >= 32 && b <= 126) ||
      b >= 128
    ) {
      printable++;
    }
  }
  return printable / sample.length >= 0.85;
}

function extractReadableStringsFromBinary(
  buffer: ArrayBuffer,
  filename: string
): string {
  const bytes = new Uint8Array(buffer);
  const strings: string[] = [];

  // ASCII printable runs (>= 5 chars)
  let current = '';
  for (let i = 0; i < bytes.length && strings.length < 1500; i++) {
    const b = bytes[i];
    if ((b >= 32 && b <= 126) || b === 9) {
      current += String.fromCharCode(b);
    } else {
      const trimmed = current.trim();
      if (trimmed.length >= 5 && /[a-zA-Z0-9]{3,}/.test(trimmed)) {
        strings.push(trimmed);
      }
      current = '';
    }
  }
  if (current.trim().length >= 5) {
    strings.push(current.trim());
  }

  // Deduplicate adjacent duplicates and join
  const unique = Array.from(new Set(strings)).slice(0, 1200);
  if (unique.length > 0) {
    return `[Binary Text Extraction: ${filename} (${bytes.byteLength} bytes)]\n\n${unique.join('\n')}`;
  }
  return `[Binary File Metadata: ${filename}]\nSize: ${bytes.byteLength} bytes\nNo readable plain text segments detected.`;
}

async function renderPdfPagesAsImagesAndExtract(
  pdf: pdfjsLib.PDFDocumentProxy,
  filename: string
): Promise<string> {
  const maxPages = Math.min(pdf.numPages, 8);
  const pageTexts: string[] = [];

  for (let i = 1; i <= maxPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    const base64 = dataUrl.split(',')[1];
    if (!base64) continue;

    const res = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: `${filename}#page-${i}.jpg`,
        mimeType: 'image/jpeg',
        dataBase64: base64,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      text?: string;
    };
    if (res.ok && data.ok && data.text?.trim()) {
      pageTexts.push(`--- Page ${i} ---\n${data.text.trim()}`);
    }
  }

  return pageTexts.join('\n\n').trim();
}

export async function extractTextFromFile(
  file: File
): Promise<ExtractedFileResult> {
  const lowerName = file.name.toLowerCase();
  const ext = lowerName.includes('.') ? lowerName.split('.').pop() || '' : '';
  const isPdf = ext === 'pdf' || file.type === 'application/pdf';

  // 1. PDF Extraction (pdfjs-dist -> server multimodal OCR -> rendered page OCR fallback)
  if (isPdf) {
    const arrayBuffer = await file.arrayBuffer();
    let cleanText = '';
    let pageCount = 0;
    let pdfProxy: pdfjsLib.PDFDocumentProxy | null = null;
    let pdfjsError: string | null = null;

    try {
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(arrayBuffer),
        cMapUrl: '/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/pdfjs/standard_fonts/',
      });
      pdfProxy = await loadingTask.promise;
      pageCount = pdfProxy.numPages;

      const pageSections: string[] = [];
      for (let i = 1; i <= pdfProxy.numPages; i++) {
        const page = await pdfProxy.getPage(i);
        const textContent = await page.getTextContent();
        const parts: string[] = [];

        for (const item of textContent.items) {
          if ('str' in item && typeof item.str === 'string') {
            const chunk = item.str;
            if (chunk.length > 0) parts.push(chunk);
            if ('hasEOL' in item && item.hasEOL) {
              parts.push('\n');
            } else if (chunk.length > 0 && !chunk.endsWith(' ')) {
              parts.push(' ');
            }
          }
        }

        // Also capture link annotations if text layer is sparse
        try {
          const annotations = await page.getAnnotations();
          for (const ann of annotations) {
            if (typeof ann?.url === 'string' && ann.url.trim()) {
              parts.push(`\n${ann.url.trim()}\n`);
            }
          }
        } catch {
          // Ignore annotation errors
        }

        const pageText = parts
          .join('')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .replace(/[ \t]{2,}/g, ' ')
          .trim();

        if (pageText) {
          pageSections.push(pageText);
        }
      }

      cleanText = pageSections.join('\n\n').trim();
    } catch (err) {
      pdfjsError = err instanceof Error ? err.message : String(err);
    }

    // Fallback A: Server-side Gemini 4 Multimodal PDF OCR (handles scanned/PowerPoint PDFs)
    if (!cleanText || containsRawPdfMarkers(cleanText)) {
      const ocrResult = await requestServerMultimodalExtract(
        file.name,
        'application/pdf',
        arrayBuffer
      );
      if (ocrResult.ok && ocrResult.text && !containsRawPdfMarkers(ocrResult.text)) {
        cleanText = ocrResult.text;
      } else if (pdfProxy) {
        // Fallback B: Render pages to JPEG and OCR via /api/extract if direct PDF OCR failed
        try {
          const renderedText = await renderPdfPagesAsImagesAndExtract(
            pdfProxy,
            file.name
          );
          if (renderedText) {
            cleanText = renderedText;
          }
        } catch {
          // Continue to final error check
        }
      }

      if (!cleanText || containsRawPdfMarkers(cleanText)) {
        // Fallback C: Extract PDF document metadata & outline/bookmarks if visual OCR is unavailable
        if (pdfProxy) {
          const metaLines: string[] = [
            `[Scanned / Image PDF Document: ${file.name}]`,
            `Pages: ${pdfProxy.numPages}`,
          ];
          try {
            const meta = await pdfProxy.getMetadata();
            const info = (meta?.info ?? {}) as Record<string, unknown>;
            for (const key of ['Title', 'Subject', 'Author', 'Creator', 'Producer', 'Keywords']) {
              const val = info[key];
              if (typeof val === 'string' && val.trim()) {
                metaLines.push(`${key}: ${val.trim()}`);
              }
            }
          } catch {
            // Ignore metadata read errors
          }
          try {
            const outline = await pdfProxy.getOutline();
            if (Array.isArray(outline) && outline.length > 0) {
              const titles = outline
                .map((item) => (typeof item?.title === 'string' ? item.title.trim() : ''))
                .filter(Boolean);
              if (titles.length > 0) {
                metaLines.push('', 'Document Outline / Bookmarks:', ...titles.map((t) => `• ${t}`));
              }
            }
          } catch {
            // Ignore outline read errors
          }
          if (ocrResult.error) {
            metaLines.push('', `OCR Note: ${ocrResult.error}`);
          }
          cleanText = metaLines.join('\n');
        } else {
          throw new Error(
            ocrResult.error ||
              pdfjsError ||
              'PDF extraction failed. Please verify the file is a valid PDF.'
          );
        }
      }
    }

    const finalPages = Math.max(1, pageCount);
    console.log(
      `PDF Extracted: ${finalPages} pages, ${cleanText.length} characters`
    );

    return {
      text: cleanText,
      pagesCount: finalPages,
      isPdf: true,
      status: 'EXTRACTED',
    };
  }

  // 2. Office & Archive Document Formats
  if (ext === 'docx') {
    return extractDocx(await file.arrayBuffer());
  }
  if (ext === 'pptx') {
    return extractPptx(await file.arrayBuffer());
  }
  if (ext === 'xlsx') {
    return extractXlsx(await file.arrayBuffer());
  }
  if (ext === 'odt' || ext === 'odp' || ext === 'ods') {
    return extractOpenDocument(await file.arrayBuffer());
  }
  if (ext === 'epub') {
    return extractEpub(await file.arrayBuffer());
  }
  if (ext === 'zip') {
    return extractZipArchive(await file.arrayBuffer(), file.name);
  }
  if (ext === 'rtf') {
    const clean = stripRtf(await file.text());
    if (!clean) throw new Error('RTF document contains no readable text.');
    return {
      text: clean,
      pagesCount: Math.max(1, Math.ceil(clean.length / 2800)),
      isPdf: false,
      status: 'EXTRACTED',
    };
  }

  // 3. Images (SVG as text; Raster images via Gemini OCR with metadata fallback)
  if (ext === 'svg' || file.type === 'image/svg+xml') {
    const svgText = await file.text();
    if (!svgText.trim()) throw new Error('The uploaded SVG file is empty.');
    return {
      text: svgText,
      pagesCount: 1,
      isPdf: false,
      status: 'EXTRACTED',
    };
  }
  if (IMAGE_MIME_MAP[ext] || file.type.startsWith('image/')) {
    const mimeType = IMAGE_MIME_MAP[ext] || file.type || 'image/png';
    const buffer = await file.arrayBuffer();
    const ocrResult = await requestServerMultimodalExtract(
      file.name,
      mimeType,
      buffer
    );
    if (ocrResult.ok && ocrResult.text) {
      return {
        text: ocrResult.text,
        pagesCount: 1,
        isPdf: false,
        status: 'EXTRACTED',
      };
    }
    return {
      text: extractReadableStringsFromBinary(buffer, file.name),
      pagesCount: 1,
      isPdf: false,
      status: 'EXTRACTED',
    };
  }

  // 4. Audio & Video (Gemini transcription with binary/metadata fallback)
  if (
    AUDIO_MIME_MAP[ext] ||
    VIDEO_MIME_MAP[ext] ||
    file.type.startsWith('audio/') ||
    file.type.startsWith('video/')
  ) {
    const mimeType =
      AUDIO_MIME_MAP[ext] ||
      VIDEO_MIME_MAP[ext] ||
      file.type ||
      'application/octet-stream';
    const buffer = await file.arrayBuffer();
    const mediaResult = await requestServerMultimodalExtract(
      file.name,
      mimeType,
      buffer
    );
    if (mediaResult.ok && mediaResult.text) {
      return {
        text: mediaResult.text,
        pagesCount: 1,
        isPdf: false,
        status: 'EXTRACTED',
      };
    }
    return {
      text: `[Media File: ${file.name}]\nMIME Type: ${mimeType}\nSize: ${buffer.byteLength} bytes\nTranscription note: ${mediaResult.error || 'Offline fallback'}`,
      pagesCount: 1,
      isPdf: false,
      status: 'EXTRACTED',
    };
  }

  // 5. Known Text / Code / Data Extensions
  if (
    SUPPORTED_TEXT_EXTENSIONS.has(ext) ||
    file.type.startsWith('text/') ||
    file.type === 'application/json' ||
    file.type === 'application/xml' ||
    file.type === 'application/javascript'
  ) {
    const text = await file.text();
    if (!text.trim()) {
      throw new Error('The uploaded text file is empty.');
    }
    if (containsRawPdfMarkers(text)) {
      throw new Error(
        'Raw PDF content detected inside a text file. Please upload the original .pdf file.'
      );
    }
    return {
      text,
      pagesCount: 1,
      isPdf: false,
      status: 'EXTRACTED',
    };
  }

  // 6. Any Other / Extensionless / Unknown File Format
  const buffer = await file.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new Error(`The uploaded file "${file.name}" is empty.`);
  }

  if (looksLikePlainText(buffer)) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    if (text.trim()) {
      return {
        text,
        pagesCount: 1,
        isPdf: false,
        status: 'EXTRACTED',
      };
    }
  }

  return {
    text: extractReadableStringsFromBinary(buffer, file.name),
    pagesCount: 1,
    isPdf: false,
    status: 'EXTRACTED',
  };
}
