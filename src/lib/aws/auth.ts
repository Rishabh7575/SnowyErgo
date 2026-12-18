import "server-only";
import {
  requireCognitoRuntimeConfig,
  verifyCognitoIdentityFromRequest,
  verifyCsrfProtection,
  type CognitoAuthDeps,
} from "@/lib/aws/cognito";
import { getServerEnv } from "@/lib/aws/env";
import { UnauthorizedError } from "@/lib/utils/errors";

export interface VerifiedSession {
  userId: string;
  email?: string;
  username?: string;
  provider: string;
}

export type SessionVerifier = (
  request: Request,
) => Promise<VerifiedSession | null>;

/**
 * Creates a server-side Cognito session verifier that:
 * 1. Fails closed with AUTH_NOT_CONFIGURED if Cognito is not configured.
 * 2. Enforces CSRF checks on state-changing HTTP methods (POST/PUT/PATCH/DELETE).
 * 3. Cryptographically verifies the HttpOnly Cognito access token via aws-jwt-verify
 *    and derives `userId` strictly from the verified `sub` claim.
 */
export function createCognitoSessionVerifier(
  deps: CognitoAuthDeps = {},
): SessionVerifier {
  return async (request: Request): Promise<VerifiedSession | null> => {
    const env = (deps.getEnv ?? getServerEnv)();
    const config = requireCognitoRuntimeConfig(env);
    verifyCsrfProtection(request, config);
    const identity = await verifyCognitoIdentityFromRequest(request, deps);
    return {
      userId: identity.userId,
      ...(identity.email ? { email: identity.email } : {}),
      ...(identity.username ? { username: identity.username } : {}),
      provider: identity.provider,
    };
  };
}

/**
 * Verifies the caller's server-side session and returns the trusted user identity.
 * Defaults to the Amazon Cognito verifier when no custom test verifier is provided.
 */
export async function requireVerifiedSession(
  request: Request,
  verifier: SessionVerifier = createCognitoSessionVerifier(),
): Promise<VerifiedSession> {
  const session = await verifier(request);
  if (!session || !session.userId || session.userId.trim().length === 0) {
    throw new UnauthorizedError(
      "Authentication required. Sign in with a valid session.",
      "UNAUTHORIZED",
    );
  }

  return session;
}
