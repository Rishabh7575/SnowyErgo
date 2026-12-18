import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  AUTH_COOKIE_OPTIONS,
  buildCognitoAuthorizeUrl,
  createPkcePair,
  encodeOAuthTxPayload,
  generateOAuthState,
  requireCognitoRuntimeConfig,
  sanitizeReturnToPath,
  type CognitoAuthDeps,
} from "@/lib/aws/cognito";
import { getServerEnv } from "@/lib/aws/env";
import { withApiErrorHandling } from "@/lib/utils/api-response";

export function createAuthLoginGetHandler(deps: CognitoAuthDeps = {}) {
  return withApiErrorHandling(async (request: NextRequest) => {
    const env = (deps.getEnv ?? getServerEnv)();
    const config = requireCognitoRuntimeConfig(env);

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
      value: encodeOAuthTxPayload({
        state,
        codeVerifier,
        returnTo,
        issuedAt: Date.now(),
      }),
    });

    return response;
  });
}

export const GET = createAuthLoginGetHandler();
