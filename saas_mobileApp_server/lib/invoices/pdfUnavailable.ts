/**
 * Mobile server stand-ins for web's PDF readers (backend/lib/documentBank/ocr extractPdfText and
 * backend/lib/ocr/rasterize rasterizePdf). Both need pdfjs-dist, which is not installed here, and
 * no new dependency may be added. extract.ts catches the throw and returns { ok:false, error }, so a
 * PDF invoice read on this server stays in the review queue as a failed read ("Read again" on the web
 * app reads it). Images are read by the vision model exactly as on web.
 */
export const PDF_READ_UNAVAILABLE = 'PDF reading is not available on the mobile server (pdfjs-dist is not installed). Use "Read again" on the web app.';

export async function extractPdfText(_bytes: Buffer): Promise<string> {
    throw new Error(PDF_READ_UNAVAILABLE);
}

export async function rasterizePdf(
    _bytes: Buffer,
    _opts?: { maxPages?: number; maxEdge?: number },
): Promise<{ pages: { page: number; buffer: Buffer; mime: 'image/jpeg'; width: number; height: number; bytes: number }[]; totalPages: number; warnings: string[] }> {
    throw new Error(PDF_READ_UNAVAILABLE);
}
