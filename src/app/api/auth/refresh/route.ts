import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  AUTH_COOKIE_OPTIONS,
  generateCsrfToken,
  parseCookieHeader,
  REFRESH_TOKEN_COOKIE,
  refreshCognitoTokens,
  requireCognitoRuntimeConfig,
  tryResolveEmailFromIdToken,
  verifyCognitoAccessToken,
  verifyCsrfProtection,
  type CognitoAuthDeps,
} from "@/lib/aws/cognito";
import { getServerEnv } from "@/lib/aws/env";
import {
  enforceRateLimit,
  resolveTrustedClientKey,
  type RateLimitDeps,
} from "@/lib/aws/rate-limit";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { UnauthorizedError } from "@/lib/utils/errors";

function clearAuthCookies(res: NextResponse): NextResponse {
  res.cookies.set({ ...AUTH_COOKIE_OPTIONS.accessToken(0), value: "" });
  res.cookies.set({ ...AUTH_COOKIE_OPTIONS.idToken(0), value: "" });
  res.cookies.set({ ...AUTH_COOKIE_OPTIONS.refreshToken(0), value: "" });
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.headers.set("Pragma", "no-cache");
  return res;
}

export function createAuthRefreshPostHandler(
  deps: CognitoAuthDeps & { rateLimit?: RateLimitDeps } = {},
) {
  return async (request: NextRequest) => {
    try {
      const env = (deps.getEnv ?? getServerEnv)();
      const config = requireCognitoRuntimeConfig(env);
      verifyCsrfProtection(request, config);

      await enforceRateLimit(
        {
          policy: { scope: "auth-refresh", limit: 20, windowSeconds: 60 },
          key: resolveTrustedClientKey(request),
        },
        { ...deps.rateLimit, getEnv: () => env },
      );

      const cookies = parseCookieHeader(request.headers.get("cookie"));
      const refreshToken = cookies.get(REFRESH_TOKEN_COOKIE);
      if (!refreshToken) {
        throw new UnauthorizedError(
          "No refresh token available. Sign in again with Amazon Cognito.",
          "SESSION_EXPIRED",
        );
      }

      const tokens = await refreshCognitoTokens(refreshToken, config, deps);
      const identity = await verifyCognitoAccessToken(
        tokens.access_token,
        config,
        deps,
      );
      if (!identity.email && tokens.id_token) {
        identity.email = await tryResolveEmailFromIdToken(
          tokens.id_token,
          identity.userId,
          config,
          deps,
        );
      }

      const response = apiSuccess(
        {
          authenticated: true,
          user: {
            userId: identity.userId,
            ...(identity.email ? { email: identity.email } : {}),
            ...(identity.username ? { username: identity.username } : {}),
            provider: identity.provider,
          },
        },
        {
          dataSource: env.FOGROUTE_DATA_MODE === "aws" ? "dynamodb" : "seeded",
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
            Pragma: "no-cache",
          },
        },
      );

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
      // Only wipe tokens on invalid/expired refresh attempts, not on CSRF rejection
      if (
        error instanceof UnauthorizedError &&
        error.code === "SESSION_EXPIRED"
      ) {
        return clearAuthCookies(errRes);
      }
      errRes.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
      errRes.headers.set("Pragma", "no-cache");
      return errRes;
    }
  };
}

export const POST = createAuthRefreshPostHandler();
