import "server-only";
import { UnauthorizedError } from "@/lib/utils/errors";

export interface VerifiedSession {
  userId: string;
  email?: string;
  provider: string;
}

export type SessionVerifier = (
  request: Request,
) => Promise<VerifiedSession | null>;

/**
 * No production authentication provider (e.g. Amazon Cognito or NextAuth)
 * is currently configured in this repository. AWS write and user-scoped read
 * endpoints fail closed until a real server-side session verifier is wired.
 */
export async function requireVerifiedSession(
  request: Request,
  verifier?: SessionVerifier,
): Promise<VerifiedSession> {
  if (!verifier) {
    throw new UnauthorizedError(
      "AWS user-scoped operations require a verified server-side session, and no authentication provider is configured in this repository yet.",
      "AUTH_NOT_CONFIGURED",
    );
  }

  const session = await verifier(request);
  if (!session || !session.userId || session.userId.trim().length === 0) {
    throw new UnauthorizedError(
      "Authentication required. Sign in with a valid session.",
      "UNAUTHORIZED",
    );
  }

  return session;
}
