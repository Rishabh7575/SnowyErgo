import {
  PayloadTooLargeError,
  ValidationError,
} from "@/lib/utils/errors";

export const DEFAULT_MAX_JSON_BODY_BYTES = 32 * 1024; // 32 KB

/**
 * Reads and parses a JSON request body while strictly enforcing byte-size limits
 * on both Content-Length (fast reject) and actual decoded UTF-8 byte length.
 */
export async function readJsonWithLimit(
  request: Request,
  maxBytes = DEFAULT_MAX_JSON_BODY_BYTES,
): Promise<unknown> {
  const contentLengthRaw = request.headers.get("content-length");
  if (contentLengthRaw) {
    const declared = Number(contentLengthRaw);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new PayloadTooLargeError(
        `Request body exceeds the ${maxBytes}-byte limit.`,
      );
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw new ValidationError("Unable to read request body");
  }

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    throw new PayloadTooLargeError(
      `Request body exceeds the ${maxBytes}-byte limit.`,
    );
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }
}
