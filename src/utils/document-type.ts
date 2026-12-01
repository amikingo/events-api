import { detectImageType } from "./image-type.js";

/** A document's format from its first bytes, never from its name: PDF, JPEG or PNG. */
export type DocumentType = { contentType: "application/pdf" | "image/jpeg" | "image/png" };

export function detectDocumentType(bytes: Buffer): DocumentType | null {
  if (bytes.length >= 5 && bytes.toString("ascii", 0, 5) === "%PDF-") return { contentType: "application/pdf" };
  const image = detectImageType(bytes);
  return image && image.contentType !== "image/webp" ? { contentType: image.contentType } : null;
}
