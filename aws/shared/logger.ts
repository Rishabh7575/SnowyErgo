export type LogLevel = "INFO" | "WARN" | "ERROR";

const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|authorization|cookie|code_verifier|oauth_code|api_key|access_key)/i;

export function redactSensitiveValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveValue(item));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveValue(v);
      }
    }
    return out;
  }
  return value;
}

export function sanitizeErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return `${err.name}: ${err.message}`.slice(0, 240);
  }
  return "Unknown error";
}

export function logStructured(
  level: LogLevel,
  service: string,
  message: string,
  context: Record<string, unknown> = {},
): void {
  const safeContext = redactSensitiveValue(context) as Record<string, unknown>;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service,
    message,
    ...safeContext,
  };

  const line = JSON.stringify(entry);
  if (level === "ERROR") {
    console.error(line);
  } else if (level === "WARN") {
    console.warn(line);
  } else {
    console.info(line);
  }
}
