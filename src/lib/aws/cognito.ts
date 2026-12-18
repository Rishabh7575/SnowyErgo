import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { JwtExpiredError } from "aws-jwt-verify/error";
import type { Jwks } from "aws-jwt-verify/jwk";
import { z } from "zod";
import { getServerEnv, isCognitoConfigured, type ServerEnv } from "@/lib/aws/env";
import {
  ConfigurationError,
  ExternalServiceError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/utils/errors";

export const ACCESS_TOKEN_COOKIE = "fogroute_access_token";
export const ID_TOKEN_COOKIE = "fogroute_id_token";
export const REFRESH_TOKEN_COOKIE = "fogroute_refresh_token";
export const OAUTH_TX_COOKIE = "fogroute_oauth_tx";
export const CSRF_COOKIE = "fogroute_csrf";
export const CSRF_HEADER = "x-fogroute-csrf";

const OAUTH_TX_MAX_AGE_SECONDS = 600;
const REFRESH_TOKEN_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const DEFAULT_ACCESS_MAX_AGE_SECONDS = 3600;

export interface CognitoRuntimeConfig {
  userPoolId: string;
  clientId: string;
  domain: string;
  redirectUri: string;
  logoutUri: string;
}

export interface CognitoJwtVerifierLike {
  verify(token: string): Promise<Record<string, unknown>>;
}

export interface CognitoAuthDeps {
  getEnv?: () => ServerEnv;
  accessVerifier?: CognitoJwtVerifierLike;
  idVerifier?: CognitoJwtVerifierLike;
  fetchFn?: typeof fetch;
}

export interface VerifiedCognitoIdentity {
  userId: string;
  email?: string;
  username?: string;
  provider: "cognito";
  expiresAtEpoch?: number;
}

export interface OAuthTransactionCookiePayload {
  state: string;
  codeVerifier: string;
  returnTo: string;
  issuedAt: number;
}

export interface CognitoTokenResponse {
  access_token: string;
  id_token?: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
}

const oauthTxSchema = z.object({
  state: z.string().min(16),
  codeVerifier: z.string().min(43),
  returnTo: z.string().min(1),
  issuedAt: z.number().int().positive(),
});

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  id_token: z.string().min(1).optional(),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce
    .number()
    .int()
    .positive()
    .default(DEFAULT_ACCESS_MAX_AGE_SECONDS),
  token_type: z.string().default("Bearer"),
});

const accessVerifierCache = new Map<string, CognitoJwtVerifierLike>();
const idVerifierCache = new Map<string, CognitoJwtVerifierLike>();

export function getCognitoRuntimeConfig(
  env: ServerEnv = getServerEnv(),
): CognitoRuntimeConfig | null {
  if (!isCognitoConfigured(env)) {
    return null;
  }
  const redirectUri = env.COGNITO_REDIRECT_URI!;
  const logoutUri =
    env.COGNITO_LOGOUT_URI ?? `${new URL(redirectUri).origin}/`;

  return {
    userPoolId: env.COGNITO_USER_POOL_ID!,
    clientId: env.COGNITO_CLIENT_ID!,
    domain: env.COGNITO_DOMAIN!,
    redirectUri,
    logoutUri,
  };
}

export function requireCognitoRuntimeConfig(
  env: ServerEnv = getServerEnv(),
): CognitoRuntimeConfig {
  const cfg = getCognitoRuntimeConfig(env);
  if (!cfg) {
    throw new UnauthorizedError(
      "Amazon Cognito authentication is not configured on the server.",
      "AUTH_NOT_CONFIGURED",
    );
  }
  return cfg;
}

/**
 * Helper for both production and offline JWKS tests using real aws-jwt-verify.
 */
export function createCognitoAccessJwtVerifier(options: {
  userPoolId: string;
  clientId: string;
  jwks?: Jwks;
}): CognitoJwtVerifierLike {
  const verifier = CognitoJwtVerifier.create({
    userPoolId: options.userPoolId,
    tokenUse: "access",
    clientId: options.clientId,
  });
  if (options.jwks) {
    verifier.cacheJwks(options.jwks);
  }
  return {
    verify: async (token: string) =>
      (await verifier.verify(token)) as unknown as Record<string, unknown>,
  };
}

export function createCognitoIdJwtVerifier(options: {
  userPoolId: string;
  clientId: string;
  jwks?: Jwks;
}): CognitoJwtVerifierLike {
  const verifier = CognitoJwtVerifier.create({
    userPoolId: options.userPoolId,
    tokenUse: "id",
    clientId: options.clientId,
  });
  if (options.jwks) {
    verifier.cacheJwks(options.jwks);
  }
  return {
    verify: async (token: string) =>
      (await verifier.verify(token)) as unknown as Record<string, unknown>,
  };
}

function getDefaultAccessVerifier(
  config: CognitoRuntimeConfig,
): CognitoJwtVerifierLike {
  const key = `${config.userPoolId}:${config.clientId}`;
  const existing = accessVerifierCache.get(key);
  if (existing) return existing;

  const created = createCognitoAccessJwtVerifier({
    userPoolId: config.userPoolId,
    clientId: config.clientId,
  });
  accessVerifierCache.set(key, created);
  return created;
}

function getDefaultIdVerifier(
  config: CognitoRuntimeConfig,
): CognitoJwtVerifierLike {
  const key = `${config.userPoolId}:${config.clientId}`;
  const existing = idVerifierCache.get(key);
  if (existing) return existing;

  const created = createCognitoIdJwtVerifier({
    userPoolId: config.userPoolId,
    clientId: config.clientId,
  });
  idVerifierCache.set(key, created);
  return created;
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a, "utf8").digest();
  const digestB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(digestA, digestB);
}

export function parseCookieHeader(
  cookieHeader: string | null,
): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!cookieHeader) return cookies;

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!name) continue;
    try {
      cookies.set(name, decodeURIComponent(rawValue));
    } catch {
      cookies.set(name, rawValue);
    }
  }

  return cookies;
}

export function sanitizeReturnToPath(
  value: string | null | undefined,
  fallback = "/dashboard",
): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\n") ||
    trimmed.includes("\r")
  ) {
    return fallback;
  }
  return trimmed;
}

export function createPkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
} {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256")
    .update(codeVerifier, "ascii")
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function generateOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function generateCsrfToken(): string {
  return randomBytes(24).toString("base64url");
}

export function getOAuthCookieSecret(env: ServerEnv = getServerEnv()): string {
  if (env.OAUTH_COOKIE_SECRET && env.OAUTH_COOKIE_SECRET.length >= 32) {
    return env.OAUTH_COOKIE_SECRET;
  }
  throw new ConfigurationError(
    "OAUTH_COOKIE_SECRET (>= 32 characters) must be configured for HMAC-signed OAuth transaction cookies.",
  );
}

function signOAuthTxPayload(b64Payload: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(b64Payload, "utf8")
    .digest("base64url");
}

export function encodeOAuthTxPayload(
  payload: OAuthTransactionCookiePayload,
  secret: string,
): string {
  const b64Payload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = signOAuthTxPayload(b64Payload, secret);
  return `${b64Payload}.${sig}`;
}

export function decodeOAuthTxPayload(
  signedCookie: string | undefined,
  secret: string,
  nowMs = Date.now(),
): OAuthTransactionCookiePayload | null {
  if (!signedCookie || !secret) return null;
  const dotIndex = signedCookie.indexOf(".");
  if (dotIndex <= 0 || dotIndex !== signedCookie.lastIndexOf(".")) {
    return null;
  }
  const b64Payload = signedCookie.slice(0, dotIndex);
  const providedSig = signedCookie.slice(dotIndex + 1);
  if (!b64Payload || !providedSig) return null;

  const expectedSig = signOAuthTxPayload(b64Payload, secret);
  if (!timingSafeStringEqual(providedSig, expectedSig)) {
    return null;
  }

  try {
    const rawJson = Buffer.from(b64Payload, "base64url").toString("utf8");
    const parsed = oauthTxSchema.safeParse(JSON.parse(rawJson));
    if (!parsed.success) return null;
    const ageMs = nowMs - parsed.data.issuedAt;
    if (ageMs < -60_000 || ageMs > OAUTH_TX_MAX_AGE_SECONDS * 1000) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function buildCognitoAuthorizeUrl(
  config: CognitoRuntimeConfig,
  params: {
    state: string;
    codeChallenge: string;
  },
): string {
  const url = new URL(`${config.domain}/oauth2/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export function buildCognitoLogoutUrl(config: CognitoRuntimeConfig): string {
  const url = new URL(`${config.domain}/logout`);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("logout_uri", config.logoutUri);
  return url.toString();
}

export async function verifyCognitoAccessToken(
  token: string,
  config: CognitoRuntimeConfig,
  deps: Pick<CognitoAuthDeps, "accessVerifier"> = {},
): Promise<VerifiedCognitoIdentity> {
  const verifier = deps.accessVerifier ?? getDefaultAccessVerifier(config);
  try {
    const payload = await verifier.verify(token);
    const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
    if (!sub) {
      throw new UnauthorizedError(
        "Cognito token does not contain a valid subject claim.",
        "UNAUTHORIZED",
      );
    }
    const username =
      typeof payload.username === "string" ? payload.username : undefined;
    const expiresAtEpoch =
      typeof payload.exp === "number" ? payload.exp : undefined;

    return {
      userId: sub,
      ...(username && username.includes("@") ? { email: username } : {}),
      ...(username ? { username } : {}),
      provider: "cognito",
      ...(expiresAtEpoch !== undefined ? { expiresAtEpoch } : {}),
    };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      throw err;
    }
    if (err instanceof JwtExpiredError) {
      throw new UnauthorizedError(
        "Authentication session has expired. Refresh your session or sign in again.",
        "SESSION_EXPIRED",
      );
    }
    throw new UnauthorizedError(
      "Invalid Cognito authentication token.",
      "UNAUTHORIZED",
    );
  }
}

export async function tryResolveEmailFromIdToken(
  idToken: string | undefined,
  expectedSub: string,
  config: CognitoRuntimeConfig,
  deps: Pick<CognitoAuthDeps, "idVerifier"> = {},
): Promise<string | undefined> {
  if (!idToken) return undefined;
  const verifier = deps.idVerifier ?? getDefaultIdVerifier(config);
  try {
    const payload = await verifier.verify(idToken);
    if (payload.sub !== expectedSub) {
      return undefined;
    }
    return typeof payload.email === "string" ? payload.email : undefined;
  } catch {
    return undefined;
  }
}

export async function verifyCognitoIdentityFromRequest(
  request: Request,
  deps: CognitoAuthDeps = {},
): Promise<VerifiedCognitoIdentity> {
  const env = (deps.getEnv ?? getServerEnv)();
  const config = requireCognitoRuntimeConfig(env);

  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const accessToken = cookies.get(ACCESS_TOKEN_COOKIE);
  if (!accessToken) {
    throw new UnauthorizedError(
      "Authentication required. Sign in with Amazon Cognito.",
      "UNAUTHORIZED",
    );
  }

  const identity = await verifyCognitoAccessToken(accessToken, config, deps);
  if (!identity.email) {
    const idToken = cookies.get(ID_TOKEN_COOKIE);
    const verifiedEmail = await tryResolveEmailFromIdToken(
      idToken,
      identity.userId,
      config,
      deps,
    );
    if (verifiedEmail) {
      identity.email = verifiedEmail;
    }
  }

  return identity;
}

export async function exchangeAuthorizationCode(
  params: {
    code: string;
    codeVerifier: string;
  },
  config: CognitoRuntimeConfig,
  deps: Pick<CognitoAuthDeps, "fetchFn"> = {},
): Promise<CognitoTokenResponse> {
  const fetchFn = deps.fetchFn ?? fetch;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.clientId,
    code: params.code,
    redirect_uri: config.redirectUri,
    code_verifier: params.codeVerifier,
  });

  let response: Response;
  try {
    response = await fetchFn(`${config.domain}/oauth2/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      cache: "no-store",
    });
  } catch {
    throw new ExternalServiceError(
      "Failed to contact Cognito token endpoint during authorization code exchange.",
    );
  }

  if (!response.ok) {
    throw new UnauthorizedError(
      `Cognito authorization code exchange failed (HTTP ${response.status}).`,
      "UNAUTHORIZED",
    );
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new ExternalServiceError(
      "Cognito token endpoint returned malformed JSON.",
    );
  }

  const parsed = tokenResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new ExternalServiceError(
      "Cognito token endpoint returned an incomplete token payload.",
    );
  }
  return parsed.data;
}

export async function refreshCognitoTokens(
  refreshToken: string,
  config: CognitoRuntimeConfig,
  deps: Pick<CognitoAuthDeps, "fetchFn"> = {},
): Promise<CognitoTokenResponse> {
  const fetchFn = deps.fetchFn ?? fetch;
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: config.clientId,
    refresh_token: refreshToken,
  });

  let response: Response;
  try {
    response = await fetchFn(`${config.domain}/oauth2/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      cache: "no-store",
    });
  } catch {
    throw new ExternalServiceError(
      "Failed to contact Cognito token endpoint during session refresh.",
    );
  }

  if (!response.ok) {
    throw new UnauthorizedError(
      "Session refresh rejected or expired. Please sign in again.",
      "SESSION_EXPIRED",
    );
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new ExternalServiceError(
      "Cognito token endpoint returned malformed refresh JSON.",
    );
  }

  const parsed = tokenResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new ExternalServiceError(
      "Cognito token endpoint returned an incomplete refresh payload.",
    );
  }
  return parsed.data;
}

/**
 * Revokes a Cognito refresh token server-side via POST /oauth2/revoke.
 * Note: Cognito JWT access tokens remain statelessly valid until their `exp`
 * claim expires (AccessTokenValidity: 15 minutes in infra/template.yaml).
 */
export async function revokeCognitoRefreshToken(
  refreshToken: string,
  config: CognitoRuntimeConfig,
  deps: Pick<CognitoAuthDeps, "fetchFn"> = {},
): Promise<boolean> {
  const fetchFn = deps.fetchFn ?? fetch;
  const body = new URLSearchParams({
    token: refreshToken,
    client_id: config.clientId,
  });

  try {
    const response = await fetchFn(`${config.domain}/oauth2/revoke`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      cache: "no-store",
    });
    return response.ok;
  } catch {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "WARN",
        service: "FogRouteCognito",
        operation: "revokeCognitoRefreshToken",
        message: "Upstream Cognito token revocation call failed",
      }),
    );
    return false;
  }
}

/**
 * Enforces CSRF protection for state-changing requests (POST/PUT/PATCH/DELETE):
 * 1. Validates Origin (or Referer) matches expected same-origin host when provided.
 * 2. Requires matching non-empty double-submit CSRF cookie + `x-fogroute-csrf` header.
 */
export function verifyCsrfProtection(
  request: Request,
  config?: CognitoRuntimeConfig | null,
): void {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return;
  }

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(request.url).origin);
  } catch {
    // Ignore unparseable request URL fallback
  }
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") ?? "https";
  if (forwardedHost) {
    allowedOrigins.add(`${forwardedProto}://${forwardedHost}`);
  }
  const hostHeader = request.headers.get("host");
  if (hostHeader) {
    allowedOrigins.add(`http://${hostHeader}`);
    allowedOrigins.add(`https://${hostHeader}`);
  }
  if (config?.redirectUri) {
    allowedOrigins.add(new URL(config.redirectUri).origin);
  }
  if (config?.logoutUri) {
    allowedOrigins.add(new URL(config.logoutUri).origin);
  }

  const originHeader = request.headers.get("origin");
  if (originHeader) {
    if (!allowedOrigins.has(originHeader)) {
      throw new ForbiddenError(
        "Cross-origin state-changing request blocked by CSRF policy.",
      );
    }
  } else {
    const refererHeader = request.headers.get("referer");
    if (refererHeader) {
      let refererOrigin = "";
      try {
        refererOrigin = new URL(refererHeader).origin;
      } catch {
        throw new ForbiddenError(
          "Malformed Referer header blocked by CSRF policy.",
        );
      }
      if (!allowedOrigins.has(refererOrigin)) {
        throw new ForbiddenError(
          "Cross-origin Referer blocked by CSRF policy.",
        );
      }
    }
  }

  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const csrfCookie = cookies.get(CSRF_COOKIE);
  const csrfHeader = request.headers.get(CSRF_HEADER)?.trim();

  if (
    !csrfCookie ||
    !csrfHeader ||
    csrfCookie.length < 16 ||
    !timingSafeStringEqual(csrfCookie, csrfHeader)
  ) {
    throw new ForbiddenError(
      "Missing or mismatched CSRF token header.",
    );
  }
}

export function rejectClientSuppliedUserIdentity(request: Request): void {
  if (request.headers.has("x-user-id")) {
    throw new ValidationError(
      "x-user-id header is forbidden; user identity is derived strictly from verified Cognito claims.",
    );
  }
  try {
    const url = new URL(request.url);
    if (url.searchParams.has("userId")) {
      throw new ValidationError(
        "userId query parameter is forbidden; user identity is derived strictly from verified Cognito claims.",
      );
    }
  } catch (err) {
    if (err instanceof ValidationError) throw err;
  }
}

export const AUTH_COOKIE_OPTIONS = {
  accessToken: (maxAge = DEFAULT_ACCESS_MAX_AGE_SECONDS) => ({
    name: ACCESS_TOKEN_COOKIE,
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  }),
  idToken: (maxAge = DEFAULT_ACCESS_MAX_AGE_SECONDS) => ({
    name: ID_TOKEN_COOKIE,
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  }),
  refreshToken: (maxAge = REFRESH_TOKEN_MAX_AGE_SECONDS) => ({
    name: REFRESH_TOKEN_COOKIE,
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    path: "/api/auth",
    maxAge,
  }),
  oauthTx: () => ({
    name: OAUTH_TX_COOKIE,
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    path: "/api/auth",
    maxAge: OAUTH_TX_MAX_AGE_SECONDS,
  }),
  csrf: () => ({
    name: CSRF_COOKIE,
    httpOnly: false,
    secure: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: REFRESH_TOKEN_MAX_AGE_SECONDS,
  }),
} as const;
