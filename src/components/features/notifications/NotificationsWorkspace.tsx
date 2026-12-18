"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, Check, Mail } from "lucide-react";
import type { AlertNotification } from "@/lib/types";
import { buildCsrfHeaders } from "@/components/features/auth/AuthContext";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  RiskBadge,
  SectionHeader,
  SkeletonCard,
  useToast,
} from "@/components/ui";
import { OverviewAuthOrErrorState } from "@/components/features/overview/usePlatformOverview";

interface NotificationRow extends AlertNotification {
  deliveryState?: "PENDING" | "SENT" | "FAILED" | "SKIPPED_SNS_DISABLED" | string;
  snsMessageId?: string | null;
}

function formatIst(iso: string): string {
  try {
    return `${new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })} IST`;
  } catch {
    return "Unavailable";
  }
}

export function NotificationsWorkspace() {
  const { pushToast } = useToast();
  const [items, setItems] = React.useState<NotificationRow[]>([]);
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [totalCount, setTotalCount] = React.useState(0);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [dataMode, setDataMode] = React.useState<"local" | "aws">("local");
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);

  const fetchPage = React.useCallback(
    async (cursor?: string | null) => {
      const qs = new URLSearchParams({ limit: "15" });
      if (unreadOnly) qs.set("unreadOnly", "true");
      if (cursor) qs.set("cursor", cursor);

      const res = await fetch(`/api/notifications?${qs.toString()}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          notifications: NotificationRow[];
          nextCursor: string | null;
          hasMore: boolean;
          totalCount: number;
          unreadCount: number;
          dataMode: "local" | "aws";
        };
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        return {
          ok: false as const,
          error: json.error?.message ?? "Unable to load notifications.",
          errorCode: json.error?.code ?? null,
        };
      }
      return { ok: true as const, data: json.data };
    },
    [unreadOnly],
  );

  const applyPageData = React.useCallback(
    (
      data: {
        notifications: NotificationRow[];
        nextCursor: string | null;
        hasMore: boolean;
        totalCount: number;
        unreadCount: number;
        dataMode: "local" | "aws";
      },
      append: boolean,
    ) => {
      if (append) {
        setItems((prev) => [...prev, ...data.notifications]);
      } else {
        setItems(data.notifications);
      }
      setNextCursor(data.nextCursor);
      setHasMore(data.hasMore);
      setTotalCount(data.totalCount);
      setUnreadCount(data.unreadCount);
      setDataMode(data.dataMode);
    },
    [],
  );

  React.useEffect(() => {
    let cancelled = false;
    fetchPage(null).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setError(result.error);
        setErrorCode(result.errorCode);
      } else {
        applyPageData(result.data, false);
        setError(null);
        setErrorCode(null);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchPage, applyPageData]);

  async function handleReload() {
    setLoading(true);
    const result = await fetchPage(null);
    if (!result.ok) {
      setError(result.error);
      setErrorCode(result.errorCode);
    } else {
      applyPageData(result.data, false);
      setError(null);
      setErrorCode(null);
    }
    setLoading(false);
  }

  async function handleLoadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    const result = await fetchPage(nextCursor);
    if (!result.ok) {
      setError(result.error);
      setErrorCode(result.errorCode);
    } else {
      applyPageData(result.data, true);
      setError(null);
      setErrorCode(null);
    }
    setLoadingMore(false);
  }

  async function handleMarkRead(notificationId: string) {
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        credentials: "same-origin",
        headers: buildCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ notificationId }),
      });
      if (!res.ok) {
        pushToast({
          title: "Unable to mark read",
          description: "Verify your session and retry.",
          tone: "warning",
        });
        return;
      }
      setItems((prev) =>
        prev.map((n) =>
          n.notificationId === notificationId ? { ...n, read: true } : n,
        ),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      pushToast({
        title: "Network Error",
        description: "Unable to reach /api/notifications.",
        tone: "warning",
      });
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (error) {
    return (
      <OverviewAuthOrErrorState
        error={error}
        errorCode={errorCode}
        onRetry={() => void handleReload()}
        returnTo="/notifications"
      />
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Notification Centre"
        subtitle={`In-app inbox (${totalCount} total, ${unreadCount} unread, mode: ${dataMode}). In-app alerts are tracked separately from SNS email delivery.`}
        actions={
          <div className="flex gap-2">
            <Button
              variant={!unreadOnly ? "primary" : "secondary"}
              size="sm"
              onClick={() => setUnreadOnly(false)}
            >
              All
            </Button>
            <Button
              variant={unreadOnly ? "primary" : "secondary"}
              size="sm"
              onClick={() => setUnreadOnly(true)}
            >
              Unread ({unreadCount})
            </Button>
          </div>
        }
      />

      {items.length === 0 ? (
        <EmptyState
          title={unreadOnly ? "All caught up" : "No notifications yet"}
          description="High and critical connection risk escalations will appear here as they are processed by ConnectionRiskEvaluator."
        />
      ) : (
        <div className="space-y-3">
          {items.map((n) => (
            <Card
              key={n.notificationId}
              className={`border-[#27272A] ${n.read ? "bg-[#09090B]" : "bg-[#111113]"}`}
            >
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <Bell className="h-3.5 w-3.5 text-[#FAFAFA]" />
                      {n.title}
                      {!n.read && (
                        <span className="h-2 w-2 rounded-full bg-[#FAFAFA]" aria-label="Unread" />
                      )}
                    </CardTitle>
                    <CardDescription className="mt-0.5 tabular-nums">
                      {formatIst(n.createdAtIso)} · Journey {n.journeyId}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded border border-[#27272A] bg-[#18181B] px-2 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
                      <Mail className="h-3 w-3" />
                      {n.deliveryState === "SENT"
                        ? "Email Sent (SNS)"
                        : n.deliveryState === "FAILED"
                          ? "Email Failed"
                          : n.deliveryState === "SKIPPED_SNS_DISABLED"
                            ? "In-App Only (SNS Off)"
                            : "Email Pending"}
                    </span>
                    <RiskBadge tier={n.riskTier} />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <p className="text-[#A1A1AA]">{n.message}</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href="/tracking">
                    <Button variant="secondary" size="sm">
                      View Journey
                    </Button>
                  </Link>
                  {!n.read && (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Check className="h-3.5 w-3.5" />}
                      onClick={() => void handleMarkRead(n.notificationId)}
                    >
                      Mark Read
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}

          {hasMore && (
            <div className="flex justify-center pt-2">
              <Button
                variant="secondary"
                size="sm"
                isLoading={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                Load More Notifications
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
