import type { NextRequest } from "next/server";
import {
  ACCESS_TOKEN_COOKIE,
  AUTH_COOKIE_OPTIONS,
  CSRF_COOKIE,
  generateCsrfToken,
  getCognitoRuntimeConfig,
  parseCookieHeader,
  REFRESH_TOKEN_COOKIE,
  verifyCognitoIdentityFromRequest,
  type CognitoAuthDeps,
} from "@/lib/aws/cognito";
import { getServerEnv } from "@/lib/aws/env";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";
import { UnauthorizedError } from "@/lib/utils/errors";

export function createAuthSessionGetHandler(deps: CognitoAuthDeps = {}) {
  return withApiErrorHandling(async (request: NextRequest) => {
    const env = (deps.getEnv ?? getServerEnv)();
    const config = getCognitoRuntimeConfig(env);
    const dataSource = env.FOGROUTE_DATA_MODE === "aws" ? "dynamodb" : "seeded";

    if (!config) {
      return apiSuccess(
        {
          authenticated: false,
          authConfigured: false,
          dataMode: env.FOGROUTE_DATA_MODE,
          expired: false,
          canRefresh: false,
          user: null,
        },
        {
          dataSource,
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
            Pragma: "no-cache",
          },
        },
      );
    }

    const cookies = parseCookieHeader(request.headers.get("cookie"));
    const hasAccessCookie = Boolean(cookies.get(ACCESS_TOKEN_COOKIE));
    const hasRefreshCookie = Boolean(cookies.get(REFRESH_TOKEN_COOKIE));

    if (!hasAccessCookie) {
      return apiSuccess(
        {
          authenticated: false,
          authConfigured: true,
          dataMode: env.FOGROUTE_DATA_MODE,
          expired: false,
          canRefresh: hasRefreshCookie,
          user: null,
        },
        {
          dataSource,
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
            Pragma: "no-cache",
          },
        },
      );
    }

    try {
      const identity = await verifyCognitoIdentityFromRequest(request, deps);
      const response = apiSuccess(
        {
          authenticated: true,
          authConfigured: true,
          dataMode: env.FOGROUTE_DATA_MODE,
          expired: false,
          canRefresh: hasRefreshCookie,
          user: {
            userId: identity.userId,
            ...(identity.email ? { email: identity.email } : {}),
            ...(identity.username ? { username: identity.username } : {}),
            provider: identity.provider,
          },
        },
        {
          dataSource,
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
            Pragma: "no-cache",
          },
        },
      );

      // Ensure CSRF double-submit token cookie exists for authenticated client POST requests
      if (!cookies.get(CSRF_COOKIE)) {
        response.cookies.set({
          ...AUTH_COOKIE_OPTIONS.csrf(),
          value: generateCsrfToken(),
        });
      }

      return response;
    } catch (error) {
      const isExpired =
        error instanceof UnauthorizedError && error.code === "SESSION_EXPIRED";

      const response = apiSuccess(
        {
          authenticated: false,
          authConfigured: true,
          dataMode: env.FOGROUTE_DATA_MODE,
          expired: isExpired,
          canRefresh: hasRefreshCookie,
          user: null,
        },
        {
          dataSource,
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
            Pragma: "no-cache",
          },
        },
      );

      if (hasRefreshCookie && !cookies.get(CSRF_COOKIE)) {
        response.cookies.set({
          ...AUTH_COOKIE_OPTIONS.csrf(),
          value: generateCsrfToken(),
        });
      }

      return response;
    }
  });
}

export const GET = createAuthSessionGetHandler();
