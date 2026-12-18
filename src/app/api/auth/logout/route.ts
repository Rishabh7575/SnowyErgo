import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  AUTH_COOKIE_OPTIONS,
  buildCognitoLogoutUrl,
  getCognitoRuntimeConfig,
  parseCookieHeader,
  REFRESH_TOKEN_COOKIE,
  revokeCognitoRefreshToken,
  verifyCsrfProtection,
  type CognitoAuthDeps,
} from "@/lib/aws/cognito";
import { getServerEnv } from "@/lib/aws/env";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";

export function createAuthLogoutPostHandler(deps: CognitoAuthDeps = {}) {
  return withApiErrorHandling(async (request: NextRequest) => {
    const env = (deps.getEnv ?? getServerEnv)();
    const config = getCognitoRuntimeConfig(env);

    verifyCsrfProtection(request, config);

    let revoked = false;
    if (config) {
      const cookies = parseCookieHeader(request.headers.get("cookie"));
      const refreshToken = cookies.get(REFRESH_TOKEN_COOKIE);
      if (refreshToken) {
        revoked = await revokeCognitoRefreshToken(refreshToken, config, deps);
      }
    }

    const response = apiSuccess(
      {
        loggedOut: true,
        revoked,
        cognitoLogoutUrl: config ? buildCognitoLogoutUrl(config) : null,
      },
      {
        dataSource: env.FOGROUTE_DATA_MODE === "aws" ? "dynamodb" : "seeded",
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
        },
      },
    );

    response.cookies.set({ ...AUTH_COOKIE_OPTIONS.accessToken(0), value: "" });
    response.cookies.set({ ...AUTH_COOKIE_OPTIONS.idToken(0), value: "" });
    response.cookies.set({ ...AUTH_COOKIE_OPTIONS.refreshToken(0), value: "" });
    response.cookies.set({
      ...AUTH_COOKIE_OPTIONS.oauthTx(),
      maxAge: 0,
      value: "",
    });
    response.cookies.set({
      ...AUTH_COOKIE_OPTIONS.csrf(),
      maxAge: 0,
      value: "",
    });

    return response;
  });
}

export const POST = createAuthLogoutPostHandler();
