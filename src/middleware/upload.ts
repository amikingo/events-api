import type { RequestHandler } from "express";
import multer from "multer";
import { filesConfig } from "../config/files.js";
import { PayloadTooLargeError, ValidationAppError } from "../errors/app-errors.js";
import { DOCUMENT_MAX_BYTES } from "../utils/organizer-application.js";

/**
 * Parses a one-file upload: multipart/form-data with exactly one file in the field "file" and nothing else. Memory
 * storage only, so nothing is written until the service has checked the file. Runs after authentication and
 * permission checks, so an unauthorized caller can never make the server buffer a file.
 */
function singleFileUpload(noun: "image" | "document", maxBytes: number): RequestHandler {
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 0, parts: 1 },
  }).single("file");

  const problems: Record<string, string> = {
    LIMIT_PART_COUNT: `Send only the ${noun}, in the field 'file'`,
    LIMIT_FILE_COUNT: `Send exactly one ${noun}`,
    LIMIT_FIELD_COUNT: `Send only the ${noun}, with no other fields`,
    LIMIT_UNEXPECTED_FILE: `Send the ${noun} in the field 'file'`,
  };

  return (req, res, next) => {
    parse(req, res, (error: unknown) => {
      if (!error) {
        next();
        return;
      }
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          next(new PayloadTooLargeError(`The ${noun} must be ${maxBytes / (1024 * 1024)} MB or smaller`));
          return;
        }
        const message = problems[error.code] ?? `The upload is not a single ${noun} in the field 'file'`;
        next(new ValidationAppError("Request validation failed", { issues: [{ path: "body", message, code: error.code.toLowerCase() }] }));
        return;
      }
      // Memory storage cannot fail, so anything else is the parser refusing the body (missing boundary, cut-off form).
      next(
        new ValidationAppError(
          "Request validation failed",
          { issues: [{ path: "body", message: "The multipart/form-data body could not be read", code: "malformed_multipart" }] },
          { cause: error },
        ),
      );
    });
  };
}

/** Event covers and ticket design pictures. */
export const singleImageUpload = singleFileUpload("image", filesConfig.coverMaxBytes);

/** An organizer applicant's business licence. */
export const singleDocumentUpload = singleFileUpload("document", DOCUMENT_MAX_BYTES);
