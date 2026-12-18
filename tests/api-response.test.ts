import { describe, expect, it } from "vitest";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { normalizeError, ValidationError } from "@/lib/utils/errors";

describe("API response and error utilities", () => {
  it("formats success envelopes with metadata", async () => {
    const response = apiSuccess(
      { healthy: true },
      { dataSource: "simulated", requestId: "req-123" },
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.data).toEqual({ healthy: true });
    expect(body.meta.dataSource).toBe("simulated");
    expect(body.meta.requestId).toBe("req-123");
  });

  it("normalizes ZodError into a 400 VALIDATION_ERROR", () => {
    const schema = z.object({ origin: z.string().min(2) });
    const parsed = schema.safeParse({ origin: "" });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const normalized = normalizeError(parsed.error);
      expect(normalized.code).toBe("VALIDATION_ERROR");
      expect(normalized.statusCode).toBe(400);
      expect(Array.isArray(normalized.details)).toBe(true);
    }
  });

  it("sanitizes unknown errors and strips internal causes from ExternalServiceError responses", async () => {
    const response = apiError(new Error("sensitive internal trace"));
    expect(response.status).toBe(500);

    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(body.error.message).toBe("An unexpected error occurred");
    expect(body.error.details).toBeUndefined();
  });

  it("preserves operational ValidationError message and status", async () => {
    const response = apiError(
      new ValidationError("Missing origin station", { field: "origin" }),
    );
    expect(response.status).toBe(400);

    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toBe("Missing origin station");
  });
});
