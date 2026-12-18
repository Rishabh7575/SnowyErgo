"use client";

import {
  AlertCircle,
  CheckCircle2,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useAuthSession } from "@/components/features/auth/AuthContext";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  StatusIndicator,
} from "@/components/ui";

export function AuthSessionPanel() {
  const auth = useAuthSession();

  return (
    <Card className="border-[#27272A] bg-[#111113]">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#FAFAFA]" aria-hidden="true" />
            <CardTitle>Amazon Cognito Session</CardTitle>
          </div>
          <StatusIndicator
            status={
              auth.authenticated
                ? "NOMINAL"
                : auth.expired
                  ? "DEGRADED"
                  : auth.dataMode === "aws"
                    ? "OFFLINE"
                    : "SIMULATED"
            }
            label={
              auth.authenticated
                ? "Verified Session"
                : auth.expired
                  ? "Session Expired"
                  : auth.dataMode === "aws"
                    ? "Unauthenticated"
                    : "Local Demo Mode"
            }
          />
        </div>
        <CardDescription>
          OAuth 2.0 Authorization Code + PKCE session verified via HttpOnly
          cookies and AWS JWT signature validation.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {auth.loading ? (
          <p className="text-xs text-[#71717A]">Checking session state...</p>
        ) : auth.authenticated && auth.user ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#27272A] bg-[#09090B] p-4 sm:grid-cols-3">
              <div>
                <p className="text-[11px] text-[#71717A]">Authenticated User</p>
                <p className="mt-1 truncate text-xs font-medium text-[#FAFAFA]">
                  {auth.user.email ?? auth.user.username ?? "Cognito Passenger"}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#71717A]">
                  Verified Cognito Sub (userId)
                </p>
                <p className="mt-1 truncate font-mono text-xs text-[#A1A1AA]">
                  {auth.user.userId}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#71717A]">Runtime Data Mode</p>
                <p className="mt-1 font-mono text-xs text-[#FAFAFA] uppercase">
                  {auth.dataMode}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void auth.refreshSession()}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                Refresh Token
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void auth.signOut()}
                leftIcon={<LogOut className="h-3.5 w-3.5" />}
              >
                Sign Out
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-[#27272A] bg-[#09090B] p-3.5 text-xs text-[#A1A1AA]">
              {auth.expired ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#71717A]" />
              )}
              <div>
                <p className="font-medium text-[#FAFAFA]">
                  {auth.expired
                    ? "Your access token has expired"
                    : auth.authConfigured
                      ? "Sign in required for AWS user-scoped persistence"
                      : auth.dataMode === "aws"
                        ? "AWS mode is fail-closed: Cognito env vars are not configured"
                        : "Running on simulated seeded rail scenarios"}
                </p>
                <p className="mt-1 leading-relaxed text-[#71717A]">
                  {auth.authConfigured
                    ? "Tokens are stored exclusively in Secure HttpOnly cookies and never exposed to browser storage."
                    : "Configure COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID, COGNITO_DOMAIN, and COGNITO_REDIRECT_URI on the server to enable Cognito Hosted UI login."}
                </p>
              </div>
            </div>

            {auth.authConfigured && (
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  size="sm"
                  onClick={() => auth.signIn("/settings")}
                  leftIcon={<LogIn className="h-3.5 w-3.5" />}
                >
                  {auth.expired
                    ? "Sign In Again with Cognito"
                    : "Sign In with Cognito"}
                </Button>
                {auth.canRefresh && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void auth.refreshSession()}
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  >
                    Refresh Session
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
