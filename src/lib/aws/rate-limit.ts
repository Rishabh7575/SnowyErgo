import "server-only";
import { DynamoDBDocumentClient, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoDocClient } from "@/lib/aws/clients";
import { getDynamoTableNames } from "@/lib/aws/config";
import { getServerEnv, type ServerEnv } from "@/lib/aws/env";
import { TooManyRequestsError } from "@/lib/utils/errors";

export interface RateLimitDeps {
  docClient?: Pick<DynamoDBDocumentClient, "send">;
  rateLimitsTable?: string;
  getEnv?: () => ServerEnv;
}

export interface RateLimitPolicy {
  scope: string;
  limit: number;
  windowSeconds: number;
}

/**
 * Extracts a client identity key safely for rate limiting.
 *
 * IMPORTANT: Never trust the leftmost X-Forwarded-For value because clients
 * can spoof arbitrary leading entries. In AWS CloudFront / Amplify Gen 3,
 * the rightmost X-Forwarded-For address is appended by the trusted edge proxy.
 */
export function resolveTrustedClientKey(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    const edgeIp = parts[parts.length - 1];
    if (edgeIp) return edgeIp;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown-edge";
}

/**
 * Distributed fixed-window rate limiter backed by DynamoDB conditional atomic
 * counters with TTL (no in-memory maps in serverless production).
 * Skipped automatically in local seeded demo mode.
 */
export async function enforceRateLimit(
  params: {
    policy: RateLimitPolicy;
    key: string;
    nowMs?: number;
  },
  deps: RateLimitDeps = {},
): Promise<{ allowed: true; skipped?: boolean }> {
  const env = (deps.getEnv ?? getServerEnv)();
  if (env.FOGROUTE_DATA_MODE !== "aws") {
    return { allowed: true, skipped: true };
  }

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const windowBucket = Math.floor(nowSec / params.policy.windowSeconds);
  const expiresAtEpoch = (windowBucket + 2) * params.policy.windowSeconds;
  const retryAfterSeconds = Math.max(
    1,
    (windowBucket + 1) * params.policy.windowSeconds - nowSec,
  );
  const rateKey = `rl#${params.policy.scope}#${windowBucket}#${params.key}`;

  const client = deps.docClient ?? getDynamoDocClient();
  const tableName = deps.rateLimitsTable ?? getDynamoTableNames(env).rateLimits;

  try {
    await client.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { rateKey },
        UpdateExpression:
          "SET #cnt = if_not_exists(#cnt, :zero) + :one, expiresAtEpoch = :ttl",
        ConditionExpression:
          "attribute_not_exists(#cnt) OR #cnt < :limit",
        ExpressionAttributeNames: { "#cnt": "count" },
        ExpressionAttributeValues: {
          ":zero": 0,
          ":one": 1,
          ":limit": params.policy.limit,
          ":ttl": expiresAtEpoch,
        },
      }),
    );
    return { allowed: true };
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
      throw new TooManyRequestsError(
        `Rate limit exceeded for ${params.policy.scope}. Retry in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      );
    }
    throw err;
  }
}
