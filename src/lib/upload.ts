/**
 * Leave-attachment sanitisation. The browser-supplied MIME type and file name
 * are never trusted: the type comes from magic bytes, the name is rebuilt.
 */
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

export type AllowedMime = "application/pdf" | "image/png" | "image/jpeg";

export function sniffMime(buf: Uint8Array): { mime: AllowedMime; ext: string } | null {
  if (buf.length >= 5 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d) {
    return { mime: "application/pdf", ext: "pdf" }; // %PDF-
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length >= 8 && png.every((b, i) => buf[i] === b)) return { mime: "image/png", ext: "png" };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  return null;
}

/** PDFs that carry scripts, launch actions or embedded files are refused. */
const ACTIVE_PDF_MARKERS = ["/JavaScript", "/JS", "/Launch", "/EmbeddedFile", "/OpenAction", "/AA", "/RichMedia", "/XFA"];

export function pdfHasActiveContent(buf: Uint8Array): boolean {
  const text = Buffer.from(buf).toString("latin1");
  return ACTIVE_PDF_MARKERS.some((m) => new RegExp(`${m.replace("/", "\\/")}(?![A-Za-z])`).test(text));
}

export function safeFileName(original: string, ext: string): string {
  const base = original
    .replace(/\.[^.]*$/, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "attachment"}.${ext}`;
}

export type AttachmentCheck =
  | { ok: true; mime: AllowedMime; fileName: string }
  | { ok: false; message: string };

export function checkAttachment(buf: Uint8Array, originalName: string): AttachmentCheck {
  if (buf.length === 0) return { ok: false, message: "The attached file is empty." };
  if (buf.length > MAX_ATTACHMENT_BYTES) return { ok: false, message: "Attachment must be 2 MB or smaller." };
  const kind = sniffMime(buf);
  if (!kind) return { ok: false, message: "Only PDF, PNG or JPEG files are accepted." };
  if (kind.mime === "application/pdf" && pdfHasActiveContent(buf)) {
    return { ok: false, message: "This PDF contains scripts or embedded files and was rejected. Please upload a plain scan." };
  }
  return { ok: true, mime: kind.mime, fileName: safeFileName(originalName, kind.ext) };
}
