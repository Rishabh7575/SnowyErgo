import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  AUTH_COOKIE_OPTIONS,
  decodeOAuthTxPayload,
  exchangeAuthorizationCode,
  generateCsrfToken,
  getOAuthCookieSecret,
  OAUTH_TX_COOKIE,
  parseCookieHeader,
  requireCognitoRuntimeConfig,
  sanitizeReturnToPath,
  timingSafeStringEqual,
  verifyCognitoAccessToken,
  type CognitoAuthDeps,
} from "@/lib/aws/cognito";
import { getServerEnv } from "@/lib/aws/env";
import { apiError } from "@/lib/utils/api-response";
import { UnauthorizedError, ValidationError } from "@/lib/utils/errors";

function clearOAuthTxCookie(res: NextResponse): NextResponse {
  res.cookies.set({
    ...AUTH_COOKIE_OPTIONS.oauthTx(),
    maxAge: 0,
    value: "",
  });
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.headers.set("Pragma", "no-cache");
  return res;
}

export function createAuthCallbackGetHandler(deps: CognitoAuthDeps = {}) {
  return async (request: NextRequest) => {
    try {
      const env = (deps.getEnv ?? getServerEnv)();
      const config = requireCognitoRuntimeConfig(env);
      const cookieSecret = getOAuthCookieSecret(env);

      const sp = request.nextUrl.searchParams;
      const oauthError = sp.get("error");
      if (oauthError) {
        const desc = sp.get("error_description") ?? oauthError;
        throw new UnauthorizedError(
          `Cognito sign-in did not complete: ${desc}`,
          "UNAUTHORIZED",
        );
      }

      const code = sp.get("code")?.trim();
      const state = sp.get("state")?.trim();
      if (!code || !state) {
        throw new ValidationError(
          "OAuth callback is missing required authorization code or state parameter.",
        );
      }

      const cookies = parseCookieHeader(request.headers.get("cookie"));
      const tx = decodeOAuthTxPayload(
        cookies.get(OAUTH_TX_COOKIE),
        cookieSecret,
      );
      if (!tx || !timingSafeStringEqual(tx.state, state)) {
        throw new UnauthorizedError(
          "Invalid or expired OAuth state parameter. Restart sign-in.",
          "UNAUTHORIZED",
        );
      }

      // Exchange code server-side using PKCE code_verifier (no client secret)
      const tokens = await exchangeAuthorizationCode(
        {
          code,
          codeVerifier: tx.codeVerifier,
        },
        config,
        deps,
      );

      // Verify Cognito JWT before trusting or setting cookies
      await verifyCognitoAccessToken(tokens.access_token, config, deps);

      const safeReturnTo = sanitizeReturnToPath(tx.returnTo, "/dashboard");
      const targetUrl = new URL(safeReturnTo, new URL(config.redirectUri).origin);

      const response = NextResponse.redirect(targetUrl.toString(), {
        status: 302,
      });
      clearOAuthTxCookie(response);

      response.cookies.set({
        ...AUTH_COOKIE_OPTIONS.accessToken(tokens.expires_in),
        value: tokens.access_token,
      });

      if (tokens.id_token) {
        response.cookies.set({
          ...AUTH_COOKIE_OPTIONS.idToken(tokens.expires_in),
          value: tokens.id_token,
        });
      }

      if (tokens.refresh_token) {
        response.cookies.set({
          ...AUTH_COOKIE_OPTIONS.refreshToken(),
          value: tokens.refresh_token,
        });
      }

      response.cookies.set({
        ...AUTH_COOKIE_OPTIONS.csrf(),
        value: generateCsrfToken(),
      });

      return response;
    } catch (error) {
      const errRes = apiError(error);
      return clearOAuthTxCookie(errRes);
    }
  };
}

export const GET = createAuthCallbackGetHandler();
