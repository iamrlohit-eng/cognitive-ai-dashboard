export interface FileExtractionResult {
  ok: boolean;
  text: string;
  pages: number;
  isPdf: boolean;
  error?: string;
}

interface PdfJsTextItem {
  str?: string;
  hasEOL?: boolean;
}

interface PdfJsPage {
  getTextContent: () => Promise<{ items: PdfJsTextItem[] }>;
}

interface PdfJsDocument {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfJsPage>;
}

interface PdfJsLib {
  GlobalWorkerOptions: {
    workerSrc: string;
  };
  getDocument: (src: { data: ArrayBuffer }) => {
    promise: Promise<PdfJsDocument>;
  };
}

declare global {
  interface Window {
    pdfjsLib?: PdfJsLib;
  }
}

const PDFJS_WORKER_URL =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const TEXT_EXTENSIONS = [
  '.txt',
  '.md',
  '.json',
  '.csv',
  '.log',
  '.py',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.yaml',
  '.yml',
  '.sql',
  '.sh',
  '.html',
  '.css',
  '.xml',
  '.env',
];

export function containsRawPdfMarkers(text: string): boolean {
  return (
    text.includes('%PDF-1.7') ||
    text.includes('%PDF-') ||
    /\b\d+\s+\d+\s+obj\b/.test(text) ||
    text.includes('endobj') ||
    text.includes('/FlateDecode')
  );
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractTextFromFile(
  file: File
): Promise<FileExtractionResult> {
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.pdf')) {
    const pdfjsLib = window.pdfjsLib;
    if (!pdfjsLib) {
      return {
        ok: false,
        text: '',
        pages: 0,
        isPdf: true,
        error:
          'PDF Parse Error - PDF.js failed to load. Please upload a .txt version.',
      };
    }

    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;

    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      let fullText = '';

      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        let pageText = '';
        for (const item of textContent.items) {
          const str = typeof item.str === 'string' ? item.str : '';
          if (!str) {
            if (item.hasEOL) pageText += '\n';
            continue;
          }
          pageText += item.hasEOL ? `${str}\n` : `${str} `;
        }
        fullText += `${pageText.trim()}\n\n`;
      }

      const cleanText = normalizeExtractedText(fullText);

      if (
        !cleanText ||
        cleanText.includes('%PDF-1.7') ||
        cleanText.includes('1 0 obj') ||
        cleanText.includes('endobj')
      ) {
        return {
          ok: false,
          text: '',
          pages: pdf.numPages,
          isPdf: true,
          error:
            'PDF extraction failed. This PDF is scanned image, please upload .txt version.',
        };
      }

      console.log(
        `PDF Extracted: ${pdf.numPages} pages, ${cleanText.length} characters`
      );

      return {
        ok: true,
        text: cleanText,
        pages: pdf.numPages,
        isPdf: true,
      };
    } catch {
      return {
        ok: false,
        text: '',
        pages: 0,
        isPdf: true,
        error:
          'PDF extraction failed. This PDF is scanned image, please upload .txt version.',
      };
    }
  }

  const isSupportedText = TEXT_EXTENSIONS.some((ext) =>
    lowerName.endsWith(ext)
  );
  if (!isSupportedText) {
    return {
      ok: false,
      text: '',
      pages: 0,
      isPdf: false,
      error: 'Unsupported file type. Please upload .pdf or .txt',
    };
  }

  const text = await file.text();
  if (containsRawPdfMarkers(text)) {
    return {
      ok: false,
      text: '',
      pages: 0,
      isPdf: false,
      error:
        'PDF extraction failed. This PDF is scanned image, please upload .txt version.',
    };
  }

  return {
    ok: true,
    text,
    pages: 1,
    isPdf: false,
  };
}
