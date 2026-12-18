import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  AUTH_COOKIE_OPTIONS,
  buildCognitoAuthorizeUrl,
  createPkcePair,
  encodeOAuthTxPayload,
  generateOAuthState,
  getOAuthCookieSecret,
  requireCognitoRuntimeConfig,
  sanitizeReturnToPath,
  type CognitoAuthDeps,
} from "@/lib/aws/cognito";
import { getServerEnv } from "@/lib/aws/env";
import {
  enforceRateLimit,
  resolveTrustedClientKey,
  type RateLimitDeps,
} from "@/lib/aws/rate-limit";
import { withApiErrorHandling } from "@/lib/utils/api-response";

export function createAuthLoginGetHandler(
  deps: CognitoAuthDeps & { rateLimit?: RateLimitDeps } = {},
) {
  return withApiErrorHandling(async (request: NextRequest) => {
    const env = (deps.getEnv ?? getServerEnv)();
    const config = requireCognitoRuntimeConfig(env);
    const cookieSecret = getOAuthCookieSecret(env);

    await enforceRateLimit(
      {
        policy: { scope: "auth-login", limit: 10, windowSeconds: 60 },
        key: resolveTrustedClientKey(request),
      },
      { ...deps.rateLimit, getEnv: () => env },
    );

    const returnTo = sanitizeReturnToPath(
      request.nextUrl.searchParams.get("returnTo"),
      "/dashboard",
    );
    const state = generateOAuthState();
    const { codeVerifier, codeChallenge } = createPkcePair();

    const authorizeUrl = buildCognitoAuthorizeUrl(config, {
      state,
      codeChallenge,
    });

    const response = NextResponse.redirect(authorizeUrl, {
      status: 302,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    });

    response.cookies.set({
      ...AUTH_COOKIE_OPTIONS.oauthTx(),
      value: encodeOAuthTxPayload(
        {
          state,
          codeVerifier,
          returnTo,
          issuedAt: Date.now(),
        },
        cookieSecret,
      ),
    });

    return response;
  });
}

export const GET = createAuthLoginGetHandler();
