import { generateKeyPairSync, sign } from "node:crypto";
import type { Jwks } from "aws-jwt-verify/jwk";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { createAuthCallbackGetHandler } from "@/app/api/auth/callback/route";
import { createAuthLoginGetHandler } from "@/app/api/auth/login/route";
import { createAuthLogoutPostHandler } from "@/app/api/auth/logout/route";
import { createAuthRefreshPostHandler } from "@/app/api/auth/refresh/route";
import { createAuthSessionGetHandler } from "@/app/api/auth/session/route";
import {
  createJourneysGetHandler,
  createJourneysPostHandler,
} from "@/app/api/journeys/route";
import { createNotificationsGetHandler } from "@/app/api/notifications/route";
import { createCognitoSessionVerifier } from "@/lib/aws/auth";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_COOKIE,
  CSRF_HEADER,
  createCognitoAccessJwtVerifier,
  createCognitoIdJwtVerifier,
  ID_TOKEN_COOKIE,
  OAUTH_TX_COOKIE,
  REFRESH_TOKEN_COOKIE,
} from "@/lib/aws/cognito";
import { parseServerEnv } from "@/lib/aws/env";

const USER_POOL_ID = "eu-north-1_FogRoute9";
const CLIENT_ID = "7abctestclientid123456";
const ISSUER = `https://cognito-idp.eu-north-1.amazonaws.com/${USER_POOL_ID}`;
const KID = "test-key-1";

function createTestRsaKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const publicJwk = publicKey.export({ format: "jwk" }) as {
    kty: string;
    n: string;
    e: string;
  };
  const jwks: Jwks = {
    keys: [
      {
        kty: publicJwk.kty,
        n: publicJwk.n,
        e: publicJwk.e,
        kid: KID,
        alg: "RS256",
        use: "sig",
      },
    ],
  };
  return { privateKey, jwks };
}

function signTestJwt(
  payload: Record<string, unknown>,
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
  kid = KID,
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid }),
    "utf8",
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const signingInput = `${header}.${body}`;
  const signature = sign("RSA-SHA256", Buffer.from(signingInput), privateKey).toString(
    "base64url",
  );
  return `${signingInput}.${signature}`;
}

function extractCookiesFromResponse(res: Response): Map<string, string> {
  const map = new Map<string, string>();
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [];
  for (const raw of setCookies) {
    const first = raw.split(";")[0] ?? "";
    const eq = first.indexOf("=");
    if (eq > 0) {
      map.set(first.slice(0, eq).trim(), decodeURIComponent(first.slice(eq + 1).trim()));
    }
  }
  return map;
}

function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("; ");
}

describe("Amazon Cognito Authentication, JWT Verification, PKCE & CSRF Security", () => {
  const { privateKey, jwks } = createTestRsaKeypair();
  const { privateKey: wrongPrivateKey } = createTestRsaKeypair();

  const awsCognitoEnv = parseServerEnv({
    FOGROUTE_DATA_MODE: "aws",
    AWS_REGION: "eu-north-1",
    COGNITO_USER_POOL_ID: USER_POOL_ID,
    COGNITO_CLIENT_ID: CLIENT_ID,
    COGNITO_DOMAIN: "https://fogroute-test.auth.eu-north-1.amazoncognito.com",
    COGNITO_REDIRECT_URI: "http://localhost:3000/api/auth/callback",
    COGNITO_LOGOUT_URI: "http://localhost:3000/",
    OAUTH_COOKIE_SECRET: "test-hmac-secret-at-least-32-bytes-long-key",
  });

  const accessVerifier = createCognitoAccessJwtVerifier({
    userPoolId: USER_POOL_ID,
    clientId: CLIENT_ID,
    jwks,
  });
  const idVerifier = createCognitoIdJwtVerifier({
    userPoolId: USER_POOL_ID,
    clientId: CLIENT_ID,
    jwks,
  });

  const nowSec = Math.floor(Date.now() / 1000);

  function makeAccessJwt(overrides: Record<string, unknown> = {}) {
    return signTestJwt(
      {
        sub: "sub-alice-123",
        iss: ISSUER,
        client_id: CLIENT_ID,
        token_use: "access",
        scope: "openid email profile",
        username: "alice@example.com",
        auth_time: nowSec - 10,
        iat: nowSec - 10,
        exp: nowSec + 3600,
        ...overrides,
      },
      privateKey,
    );
  }

  function makeIdJwt(overrides: Record<string, unknown> = {}) {
    return signTestJwt(
      {
        sub: "sub-alice-123",
        iss: ISSUER,
        aud: CLIENT_ID,
        token_use: "id",
        email: "alice@example.com",
        email_verified: true,
        iat: nowSec - 10,
        exp: nowSec + 3600,
        ...overrides,
      },
      privateKey,
    );
  }

  it("verifies valid Cognito access JWT via aws-jwt-verify and rejects expired, wrong client_id, wrong token_use, and tampered signatures", async () => {
    const verifier = createCognitoSessionVerifier({
      getEnv: () => awsCognitoEnv,
      accessVerifier,
      idVerifier,
    });

    // Valid token -> sub returned as userId
    const validReq = new NextRequest("http://localhost:3000/api/journeys", {
      method: "GET",
      headers: {
        cookie: buildCookieHeader({
          [ACCESS_TOKEN_COOKIE]: makeAccessJwt(),
          [ID_TOKEN_COOKIE]: makeIdJwt(),
        }),
      },
    });
    const session = await verifier(validReq);
    expect(session?.userId).toBe("sub-alice-123");
    expect(session?.email).toBe("alice@example.com");
    expect(session?.provider).toBe("cognito");

    // Expired JWT -> SESSION_EXPIRED (401)
    const expiredReq = new NextRequest("http://localhost:3000/api/journeys", {
      method: "GET",
      headers: {
        cookie: buildCookieHeader({
          [ACCESS_TOKEN_COOKIE]: makeAccessJwt({ exp: nowSec - 120 }),
        }),
      },
    });
    await expect(verifier(expiredReq)).rejects.toMatchObject({
      statusCode: 401,
      code: "SESSION_EXPIRED",
    });

    // Wrong client_id -> UNAUTHORIZED (401)
    const wrongClientReq = new NextRequest("http://localhost:3000/api/journeys", {
      method: "GET",
      headers: {
        cookie: buildCookieHeader({
          [ACCESS_TOKEN_COOKIE]: makeAccessJwt({ client_id: "wrong-client-999" }),
        }),
      },
    });
    await expect(verifier(wrongClientReq)).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHORIZED",
    });

    // Wrong token_use ("id" passed where "access" is required) -> UNAUTHORIZED (401)
    const wrongUseReq = new NextRequest("http://localhost:3000/api/journeys", {
      method: "GET",
      headers: {
        cookie: buildCookieHeader({
          [ACCESS_TOKEN_COOKIE]: makeIdJwt(),
        }),
      },
    });
    await expect(verifier(wrongUseReq)).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHORIZED",
    });

    // Invalid RSA signature -> UNAUTHORIZED (401)
    const forgedJwt = signTestJwt(
      {
        sub: "sub-attacker",
        iss: ISSUER,
        client_id: CLIENT_ID,
        token_use: "access",
        exp: nowSec + 3600,
      },
      wrongPrivateKey,
    );
    const badSigReq = new NextRequest("http://localhost:3000/api/journeys", {
      method: "GET",
      headers: {
        cookie: buildCookieHeader({
          [ACCESS_TOKEN_COOKIE]: forgedJwt,
        }),
      },
    });
    await expect(verifier(badSigReq)).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHORIZED",
    });
  });

  it("executes PKCE login -> OAuth callback code exchange, validates state, sets Secure HttpOnly cookies, and blocks open redirects", async () => {
    const loginHandler = createAuthLoginGetHandler({
      getEnv: () => awsCognitoEnv,
      rateLimit: { docClient: { send: vi.fn().mockResolvedValue({}) } },
    });

    const loginRes = await loginHandler(
      new NextRequest(
        "http://localhost:3000/api/auth/login?returnTo=https://evil.example/phish",
      ),
    );
    expect(loginRes.status).toBe(302);
    const authUrl = new URL(loginRes.headers.get("location")!);
    expect(authUrl.origin).toBe(
      "https://fogroute-test.auth.eu-north-1.amazoncognito.com",
    );
    expect(authUrl.pathname).toBe("/oauth2/authorize");
    expect(authUrl.searchParams.get("response_type")).toBe("code");
    expect(authUrl.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    const state = authUrl.searchParams.get("state")!;
    expect(state.length).toBeGreaterThanOrEqual(20);

    const loginCookies = extractCookiesFromResponse(loginRes);
    const txCookie = loginCookies.get(OAUTH_TX_COOKIE)!;
    expect(txCookie).toBeTruthy();

    const setCookieHeaders = loginRes.headers.getSetCookie();
    expect(setCookieHeaders.some((c) => c.includes("HttpOnly") && c.includes("Secure"))).toBe(
      true,
    );

    const validAccessJwt = makeAccessJwt();
    const validIdJwt = makeIdJwt();
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: validAccessJwt,
          id_token: validIdJwt,
          refresh_token: "refresh-tok-123",
          expires_in: 3600,
          token_type: "Bearer",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const callbackHandler = createAuthCallbackGetHandler({
      getEnv: () => awsCognitoEnv,
      accessVerifier,
      fetchFn: mockFetch as typeof fetch,
    });

    const cbRes = await callbackHandler(
      new NextRequest(
        `http://localhost:3000/api/auth/callback?code=auth-code-xyz&state=${encodeURIComponent(state)}`,
        {
          headers: {
            cookie: buildCookieHeader({ [OAUTH_TX_COOKIE]: txCookie }),
          },
        },
      ),
    );
    expect(cbRes.status).toBe(302);
    // Sanitized fallback for malicious external returnTo
    expect(cbRes.headers.get("location")).toBe("http://localhost:3000/dashboard");

    // Ensure token exchange sent PKCE code_verifier with no client_secret
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const fetchInit = mockFetch.mock.calls[0]![1] as RequestInit;
    const sentBody = new URLSearchParams(String(fetchInit.body));
    expect(sentBody.get("grant_type")).toBe("authorization_code");
    expect(sentBody.get("client_id")).toBe(CLIENT_ID);
    expect(sentBody.get("code_verifier")?.length).toBeGreaterThanOrEqual(43);
    expect(sentBody.has("client_secret")).toBe(false);

    const cbCookies = cbRes.headers.getSetCookie();
    const accessLine = cbCookies.find((c) => c.startsWith(`${ACCESS_TOKEN_COOKIE}=`))!;
    const refreshLine = cbCookies.find((c) => c.startsWith(`${REFRESH_TOKEN_COOKIE}=`))!;
    const csrfLine = cbCookies.find((c) => c.startsWith(`${CSRF_COOKIE}=`))!;
    expect(accessLine).toContain("HttpOnly");
    expect(accessLine).toContain("Secure");
    expect(accessLine).toContain("Path=/");
    expect(refreshLine).toContain("HttpOnly");
    expect(refreshLine).toContain("Secure");
    expect(refreshLine).toContain("Path=/api/auth");
    expect(csrfLine).toContain("Secure");
    expect(csrfLine).not.toContain("HttpOnly");
  });

  it("rejects invalid OAuth state and failed authorization code exchange without setting auth cookies", async () => {
    const loginHandler = createAuthLoginGetHandler({
      getEnv: () => awsCognitoEnv,
      rateLimit: { docClient: { send: vi.fn().mockResolvedValue({}) } },
    });
    const loginRes = await loginHandler(
      new NextRequest("http://localhost:3000/api/auth/login"),
    );
    const state = new URL(loginRes.headers.get("location")!).searchParams.get(
      "state",
    )!;
    const txCookie = extractCookiesFromResponse(loginRes).get(OAUTH_TX_COOKIE)!;

    // Invalid state test
    const callbackBadState = createAuthCallbackGetHandler({
      getEnv: () => awsCognitoEnv,
      accessVerifier,
    });
    const badStateRes = await callbackBadState(
      new NextRequest(
        "http://localhost:3000/api/auth/callback?code=abc&state=tampered-state",
        {
          headers: {
            cookie: buildCookieHeader({ [OAUTH_TX_COOKIE]: txCookie }),
          },
        },
      ),
    );
    expect(badStateRes.status).toBe(401);
    const badStateCookies = extractCookiesFromResponse(badStateRes);
    expect(badStateCookies.get(ACCESS_TOKEN_COOKIE)).toBeUndefined();

    // Failed upstream code exchange
    const failingFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }),
    );
    const callbackFailedExchange = createAuthCallbackGetHandler({
      getEnv: () => awsCognitoEnv,
      accessVerifier,
      fetchFn: failingFetch as typeof fetch,
    });
    const failedRes = await callbackFailedExchange(
      new NextRequest(
        `http://localhost:3000/api/auth/callback?code=bad-code&state=${encodeURIComponent(state)}`,
        {
          headers: {
            cookie: buildCookieHeader({ [OAUTH_TX_COOKIE]: txCookie }),
          },
        },
      ),
    );
    expect(failedRes.status).toBe(401);
    expect(extractCookiesFromResponse(failedRes).get(ACCESS_TOKEN_COOKIE)).toBeUndefined();
  });

  it("supports session check, CSRF-protected token refresh, and CSRF-protected logout", async () => {
    const validAccess = makeAccessJwt();
    const validId = makeIdJwt();
    const sessionHandler = createAuthSessionGetHandler({
      getEnv: () => awsCognitoEnv,
      accessVerifier,
      idVerifier,
    });

    // Valid session never returns raw tokens
    const sessionRes = await sessionHandler(
      new NextRequest("http://localhost:3000/api/auth/session", {
        headers: {
          cookie: buildCookieHeader({
            [ACCESS_TOKEN_COOKIE]: validAccess,
            [ID_TOKEN_COOKIE]: validId,
          }),
        },
      }),
    );
    expect(sessionRes.status).toBe(200);
    const sessionText = await sessionRes.text();
    expect(sessionText).not.toContain(validAccess);
    const sessionJson = JSON.parse(sessionText);
    expect(sessionJson.data.authenticated).toBe(true);
    expect(sessionJson.data.user.userId).toBe("sub-alice-123");
    expect(sessionJson.data.user.email).toBe("alice@example.com");

    // Expired access token reports expired: true
    const expiredRes = await sessionHandler(
      new NextRequest("http://localhost:3000/api/auth/session", {
        headers: {
          cookie: buildCookieHeader({
            [ACCESS_TOKEN_COOKIE]: makeAccessJwt({ exp: nowSec - 30 }),
            [REFRESH_TOKEN_COOKIE]: "refresh-1",
          }),
        },
      }),
    );
    const expiredJson = await expiredRes.json();
    expect(expiredJson.data.authenticated).toBe(false);
    expect(expiredJson.data.expired).toBe(true);
    expect(expiredJson.data.canRefresh).toBe(true);

    // Refresh requires valid CSRF
    const refreshedAccess = makeAccessJwt({ auth_time: nowSec });
    const refreshHandler = createAuthRefreshPostHandler({
      getEnv: () => awsCognitoEnv,
      accessVerifier,
      idVerifier,
      rateLimit: { docClient: { send: vi.fn().mockResolvedValue({}) } },
      fetchFn: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            access_token: refreshedAccess,
            expires_in: 3600,
            token_type: "Bearer",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ) as typeof fetch,
    });

    const csrfToken = "csrf-token-value-1234567890";
    const refreshMissingCsrf = await refreshHandler(
      new NextRequest("http://localhost:3000/api/auth/refresh", {
        method: "POST",
        headers: {
          cookie: buildCookieHeader({
            [REFRESH_TOKEN_COOKIE]: "refresh-1",
            [CSRF_COOKIE]: csrfToken,
          }),
        },
      }),
    );
    expect(refreshMissingCsrf.status).toBe(403);

    const refreshOk = await refreshHandler(
      new NextRequest("http://localhost:3000/api/auth/refresh", {
        method: "POST",
        headers: {
          cookie: buildCookieHeader({
            [REFRESH_TOKEN_COOKIE]: "refresh-1",
            [CSRF_COOKIE]: csrfToken,
          }),
          [CSRF_HEADER]: csrfToken,
        },
      }),
    );
    expect(refreshOk.status).toBe(200);
    expect(
      extractCookiesFromResponse(refreshOk).get(ACCESS_TOKEN_COOKIE),
    ).toBe(refreshedAccess);

    // Logout calls server-side /oauth2/revoke, clears cookies, and enforces CSRF
    const revokeFetch = vi.fn().mockResolvedValue(new Response("", { status: 200 }));
    const logoutHandler = createAuthLogoutPostHandler({
      getEnv: () => awsCognitoEnv,
      fetchFn: revokeFetch as typeof fetch,
    });
    const logoutForbidden = await logoutHandler(
      new NextRequest("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: {
          cookie: buildCookieHeader({ [CSRF_COOKIE]: csrfToken }),
        },
      }),
    );
    expect(logoutForbidden.status).toBe(403);

    const logoutOk = await logoutHandler(
      new NextRequest("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: {
          cookie: buildCookieHeader({
            [CSRF_COOKIE]: csrfToken,
            [REFRESH_TOKEN_COOKIE]: "refresh-to-revoke",
          }),
          [CSRF_HEADER]: csrfToken,
        },
      }),
    );
    expect(logoutOk.status).toBe(200);
    expect(revokeFetch).toHaveBeenCalledTimes(1);
    const logoutJson = await logoutOk.json();
    expect(logoutJson.data.revoked).toBe(true);
    const logoutHeaders = logoutOk.headers.getSetCookie();
    expect(
      logoutHeaders.some(
        (c) => c.startsWith(`${ACCESS_TOKEN_COOKIE}=;`) && c.includes("Max-Age=0"),
      ),
    ).toBe(true);
    expect(
      logoutHeaders.some(
        (c) => c.startsWith(`${REFRESH_TOKEN_COOKIE}=;`) && c.includes("Max-Age=0"),
      ),
    ).toBe(true);

    // Tampered HMAC OAuth transaction cookie is rejected with 401
    const cbTampered = createAuthCallbackGetHandler({
      getEnv: () => awsCognitoEnv,
      accessVerifier,
    });
    const tamperedRes = await cbTampered(
      new NextRequest("http://localhost:3000/api/auth/callback?code=abc&state=xyz", {
        headers: {
          cookie: buildCookieHeader({
            [OAUTH_TX_COOKIE]: "eyJzdGF0ZSI6Inh5eiJ9.bad-hmac-signature",
          }),
        },
      }),
    );
    expect(tamperedRes.status).toBe(401);
  });

  it("blocks CSRF on POST /api/journeys and enforces cross-user isolation + rejects spoofed headers/query userId", async () => {
    const verifier = createCognitoSessionVerifier({
      getEnv: () => awsCognitoEnv,
      accessVerifier,
      idVerifier,
    });
    const aliceToken = makeAccessJwt({ sub: "sub-alice-only" });
    const csrfToken = "csrf-secret-double-submit-12345";

    const queryCalls: string[] = [];
    const mockDdb = {
      send: vi.fn().mockImplementation(async (cmd) => {
        if (cmd.constructor.name === "QueryCommand") {
          const uid = cmd.input.ExpressionAttributeValues?.[":uid"] as string;
          if (uid) queryCalls.push(uid);
          return { Items: [], Count: 0 };
        }
        return {};
      }),
    };

    const getJourneys = createJourneysGetHandler({
      getEnv: () => awsCognitoEnv,
      sessionVerifier: verifier,
      dynamo: { docClient: mockDdb, journeysTable: "FogRouteJourneys" },
    });
    const getNotifications = createNotificationsGetHandler({
      getEnv: () => awsCognitoEnv,
      sessionVerifier: verifier,
      dynamo: {
        docClient: mockDdb,
        notificationsTable: "FogRouteNotifications",
      },
    });
    const postJourneys = createJourneysPostHandler({
      getEnv: () => awsCognitoEnv,
      sessionVerifier: verifier,
      dynamo: { docClient: mockDdb, journeysTable: "FogRouteJourneys" },
    });

    // Cross-user isolation: query uses strictly verified sub-alice-only
    const okGet = await getJourneys(
      new NextRequest("http://localhost:3000/api/journeys", {
        headers: {
          cookie: buildCookieHeader({ [ACCESS_TOKEN_COOKIE]: aliceToken }),
        },
      }),
    );
    expect(okGet.status).toBe(200);
    await getNotifications(
      new NextRequest("http://localhost:3000/api/notifications", {
        headers: {
          cookie: buildCookieHeader({ [ACCESS_TOKEN_COOKIE]: aliceToken }),
        },
      }),
    );
    // 1 query from GET /api/journeys + 3 queries (ByCreatedAt items + unread COUNT + total COUNT) from GET /api/notifications
    expect(queryCalls).toEqual([
      "sub-alice-only",
      "sub-alice-only",
      "sub-alice-only",
      "sub-alice-only",
    ]);

    // Reject x-user-id header & userId query parameter
    const spoofHeaderRes = await getJourneys(
      new NextRequest("http://localhost:3000/api/journeys", {
        headers: {
          "x-user-id": "sub-bob",
          cookie: buildCookieHeader({ [ACCESS_TOKEN_COOKIE]: aliceToken }),
        },
      }),
    );
    expect(spoofHeaderRes.status).toBe(400);

    const spoofQueryRes = await getNotifications(
      new NextRequest("http://localhost:3000/api/notifications?userId=sub-bob", {
        headers: {
          cookie: buildCookieHeader({ [ACCESS_TOKEN_COOKIE]: aliceToken }),
        },
      }),
    );
    expect(spoofQueryRes.status).toBe(400);

    // CSRF protection: POST /api/journeys with cookies but missing x-fogroute-csrf -> 403
    const validBody = JSON.stringify({
      itineraryId: "itin-fr-12393",
      originCode: "PNBE",
      destinationCode: "NDLS",
      legs: [
        { trainNumber: "FR-12393", originCode: "PNBE", destinationCode: "NDLS" },
      ],
    });
    const csrfBlocked = await postJourneys(
      new NextRequest("http://localhost:3000/api/journeys", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: buildCookieHeader({
            [ACCESS_TOKEN_COOKIE]: aliceToken,
            [CSRF_COOKIE]: csrfToken,
          }),
        },
        body: validBody,
      }),
    );
    expect(csrfBlocked.status).toBe(403);

    // Cross-origin Origin header blocked even if CSRF token provided -> 403
    const crossOriginBlocked = await postJourneys(
      new NextRequest("http://localhost:3000/api/journeys", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "https://attacker.example",
          cookie: buildCookieHeader({
            [ACCESS_TOKEN_COOKIE]: aliceToken,
            [CSRF_COOKIE]: csrfToken,
          }),
          [CSRF_HEADER]: csrfToken,
        },
        body: validBody,
      }),
    );
    expect(crossOriginBlocked.status).toBe(403);
  });

  it("keeps local seeded demo mode working without Cognito and fails closed when AWS mode lacks Cognito config", async () => {
    const localEnv = parseServerEnv({ FOGROUTE_DATA_MODE: "local" });
    const awsNoAuthEnv = parseServerEnv({
      FOGROUTE_DATA_MODE: "aws",
      AWS_REGION: "eu-north-1",
    });

    const localGet = createJourneysGetHandler({ getEnv: () => localEnv });
    const localRes = await localGet(
      new NextRequest("http://localhost:3000/api/journeys"),
    );
    expect(localRes.status).toBe(200);
    const localJson = await localRes.json();
    expect(localJson.meta.dataSource).toBe("seeded");

    const awsUnconfiguredGet = createJourneysGetHandler({
      getEnv: () => awsNoAuthEnv,
    });
    const awsRes = await awsUnconfiguredGet(
      new NextRequest("http://localhost:3000/api/journeys"),
    );
    expect(awsRes.status).toBe(401);
    const awsJson = await awsRes.json();
    expect(awsJson.error.code).toBe("AUTH_NOT_CONFIGURED");
  });
});
