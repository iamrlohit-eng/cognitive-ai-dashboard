import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const SUPPORTED_TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'json',
  'csv',
  'log',
  'py',
  'js',
  'jsx',
  'ts',
  'tsx',
  'yaml',
  'yml',
  'sql',
  'sh',
  'env',
  'html',
  'css',
  'xml',
]);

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

export async function extractTextFromFile(
  file: File
): Promise<ExtractedFileResult> {
  const lowerName = file.name.toLowerCase();
  const ext = lowerName.includes('.') ? lowerName.split('.').pop() || '' : '';
  const isPdf = ext === 'pdf' || file.type === 'application/pdf';

  if (isPdf) {
    let cleanText = '';
    let pageCount = 0;

    try {
      const arrayBuffer = await file.arrayBuffer();
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(arrayBuffer),
      });
      const pdf = await loadingTask.promise;
      pageCount = pdf.numPages;

      const pageSections: string[] = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const parts: string[] = [];

        for (const item of textContent.items) {
          if ('str' in item && typeof item.str === 'string') {
            const chunk = item.str;
            if (chunk.length > 0) {
              parts.push(chunk);
            }
            if ('hasEOL' in item && item.hasEOL) {
              parts.push('\n');
            } else if (chunk.length > 0 && !chunk.endsWith(' ')) {
              parts.push(' ');
            }
          }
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
    } catch {
      throw new Error(
        'PDF extraction failed. This PDF is scanned image, please upload .txt version.'
      );
    }

    if (!cleanText || containsRawPdfMarkers(cleanText)) {
      throw new Error(
        'PDF extraction failed. This PDF is scanned image, please upload .txt version.'
      );
    }

    console.log(
      `PDF Extracted: ${pageCount} pages, ${cleanText.length} characters`
    );

    return {
      text: cleanText,
      pagesCount: pageCount,
      isPdf: true,
      status: 'EXTRACTED',
    };
  }

  if (SUPPORTED_TEXT_EXTENSIONS.has(ext) || file.type.startsWith('text/')) {
    const text = await file.text();
    if (!text.trim()) {
      throw new Error('The uploaded text file is empty.');
    }
    if (containsRawPdfMarkers(text)) {
      throw new Error(
        'PDF extraction failed. This PDF is scanned image, please upload .txt version.'
      );
    }
    return {
      text,
      pagesCount: 1,
      isPdf: false,
      status: 'EXTRACTED',
    };
  }

  throw new Error('Unsupported file type. Please upload .pdf or .txt');
}
