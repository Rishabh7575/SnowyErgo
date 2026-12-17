import { ValidationError } from "@/lib/utils/errors";

export const DISPLAY_TIMEZONE = "Asia/Kolkata" as const;

const istDateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: DISPLAY_TIMEZONE,
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const istTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: DISPLAY_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/**
 * Parses an ISO-8601 timestamp string into epoch milliseconds, throwing a
 * ValidationError if the timestamp is invalid.
 */
export function parseIsoTimestampMs(iso: string, fieldName = "timestamp"): number {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    throw new ValidationError(`Invalid ISO-8601 ${fieldName}: "${iso}"`);
  }
  return ms;
}

/**
 * Computes elapsed minutes between `startIso` and `endIso` (positive if end > start).
 */
export function diffMinutes(startIso: string, endIso: string): number {
  const startMs = parseIsoTimestampMs(startIso, "startIso");
  const endMs = parseIsoTimestampMs(endIso, "endIso");
  return Math.round(((endMs - startMs) / 60_000) * 100) / 100;
}

/**
 * Adds a number of minutes to an ISO timestamp and returns an ISO-8601 UTC string.
 */
export function addMinutesToIso(iso: string, minutes: number): string {
  const baseMs = parseIsoTimestampMs(iso, "iso");
  return new Date(baseMs + minutes * 60_000).toISOString();
}

/**
 * Formats an ISO-8601 timestamp for human-readable display in Asia/Kolkata (IST).
 */
export function formatIstDateTime(iso: string): string {
  const ms = parseIsoTimestampMs(iso, "iso");
  return `${istDateTimeFormatter.format(new Date(ms))} IST`;
}

export function formatIstTime(iso: string): string {
  const ms = parseIsoTimestampMs(iso, "iso");
  return `${istTimeFormatter.format(new Date(ms))} IST`;
}
