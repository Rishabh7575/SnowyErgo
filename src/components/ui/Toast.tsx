"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export type ToastTone = "success" | "info" | "warning" | "error";

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone?: ToastTone;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

const TONE_STYLES: Record<
  ToastTone,
  { border: string; Icon: typeof Info; iconClass: string }
> = {
  success: {
    border: "border-emerald-500/35",
    Icon: CheckCircle2,
    iconClass: "text-emerald-400",
  },
  info: {
    border: "border-[#53B8E8]/35",
    Icon: Info,
    iconClass: "text-[#53B8E8]",
  },
  warning: {
    border: "border-amber-500/35",
    Icon: AlertCircle,
    iconClass: "text-amber-400",
  },
  error: {
    border: "border-rose-500/35",
    Icon: AlertCircle,
    iconClass: "text-rose-400",
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastMessage[]>([]);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = React.useCallback(
    (toast: Omit<ToastMessage, "id">) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast],
  );

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2"
      >
        <AnimatePresence>
          {toasts.map((toast) => {
            const cfg = TONE_STYLES[toast.tone ?? "info"];
            const Icon = cfg.Icon;
            return (
              <motion.div
                key={toast.id}
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                className={cn(
                  "pointer-events-auto flex items-start gap-3 rounded-xl border bg-[#19283A] p-3.5 shadow-xl",
                  cfg.border,
                )}
              >
                <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", cfg.iconClass)} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#F1F5F9]">
                    {toast.title}
                  </p>
                  {toast.description && (
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      {toast.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="rounded p-1 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used inside a ToastProvider");
  }
  return ctx;
}
