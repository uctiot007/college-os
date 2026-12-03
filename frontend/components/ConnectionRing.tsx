"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, ExternalLink, LogOut, RefreshCw, ShieldAlert, X } from "lucide-react";
import type { AuthStatus } from "@/lib/types";

interface ConnectionRingProps {
  auth: AuthStatus;
  isSyncing: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onConnect: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function ConnectionRing({
  auth,
  isSyncing,
  isOpen,
  onOpenChange,
  onConnect,
  onDisconnect,
  onRefresh,
}: ConnectionRingProps) {
  const [busy, setBusy] = useState(false);

  const handleConnect = async () => {
    setBusy(true);
    try {
      await onConnect();
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await onDisconnect();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative z-40">
      {/* Top-Right Nothing Concentric Status Ring */}
      <button
        type="button"
        onClick={() => onOpenChange(!isOpen)}
        aria-label="Google Account Connection Status"
        title={
          auth.connected
            ? `Connected: ${auth.email || "Google Account"}`
            : "Disconnected — Click to connect Google Classroom & Gmail"
        }
        className="group relative flex h-12 w-12 items-center justify-center rounded-full border border-[#D4BE98]/25 bg-[#1B1E20]/90 transition-all duration-200 hover:border-[#E78A4E]/70 hover:scale-[1.03] active:scale-95"
      >
        <span className="absolute inset-1.5 rounded-full border border-[#D4BE98]/15 transition-colors group-hover:border-[#D4BE98]/35" />
        <span
          className={`relative h-3 w-3 rounded-full transition-colors ${
            auth.connected
              ? "bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.85)]"
              : "bg-[#E78A4E] pulse-accent"
          }`}
        />
        {isSyncing && (
          <span className="absolute inset-0 rounded-full border-t border-[#E78A4E] animate-spin" />
        )}
      </button>

      {/* Modal / Popover */}
      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => onOpenChange(false)}
              className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px]"
            />
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className="absolute right-0 top-14 z-50 w-[340px] sm:w-[380px] rounded-2xl border border-[#D4BE98]/20 bg-[#191C1E] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[#D4BE98]/15 pb-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        auth.connected ? "bg-emerald-400" : "bg-[#E78A4E]"
                      }`}
                    />
                    <span className="font-dot text-sm tracking-widest uppercase text-[#D4BE98]">
                      GOOGLE LINK
                    </span>
                  </div>
                  <p className="mt-1 font-mono-tech text-[11px] text-[#9B8B70]">
                    PROJECT // {auth.project_id || "college-os-516409"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="rounded-lg p-1 text-[#9B8B70] transition hover:bg-[#D4BE98]/10 hover:text-[#D4BE98]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 space-y-3.5">
                {auth.connected ? (
                  <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/5 p-3.5">
                    <div className="flex items-center gap-2 text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span className="font-mono-tech text-xs uppercase tracking-wider">
                        Synced & Active
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-sm font-medium text-[#D4BE98]">
                      {auth.email || "Authenticated Google Account"}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {["Classroom Courses", "Coursework", "College Gmail"].map((label) => (
                        <span
                          key={label}
                          className="rounded-full border border-[#D4BE98]/15 bg-[#141617]/60 px-2 py-0.5 font-mono-tech text-[10px] text-[#9B8B70]"
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#E78A4E]/35 bg-[#E78A4E]/10 p-3.5">
                    <div className="flex items-center gap-2 text-[#E78A4E]">
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      <span className="font-mono-tech text-xs uppercase tracking-wider">
                        {auth.auth_in_progress ? "Awaiting Browser Consent..." : "Disconnected"}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#D4BE98]/85">
                      {auth.auth_in_progress
                        ? "Complete sign-in in the Google OAuth browser tab. college-os will automatically sync once authorized."
                        : "Connect your Google account via Desktop OAuth to pull live Classroom deadlines and filtered college Gmail notices."}
                    </p>
                  </div>
                )}

                {auth.last_error && (
                  <div className="rounded-lg border border-[#E78A4E]/45 bg-[#E78A4E]/15 px-3 py-2 font-mono-tech text-[11px] text-[#f4b082]">
                    {auth.last_error}
                  </div>
                )}

                <div className="flex flex-col gap-2 pt-1">
                  {!auth.connected ? (
                    <button
                      type="button"
                      disabled={busy || !auth.credentials_configured}
                      onClick={handleConnect}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#E78A4E] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#141617] transition hover:bg-[#f09b63] disabled:opacity-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {auth.auth_in_progress || busy
                        ? "Waiting for Google Consent..."
                        : "Connect Google Account"}
                    </button>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={onRefresh}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-[#D4BE98]/20 bg-[#D4BE98]/10 px-3 py-2.5 font-mono-tech text-xs text-[#D4BE98] transition hover:border-[#E78A4E]/50 hover:bg-[#D4BE98]/15 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                        Refresh Sync
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleDisconnect}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-[#E78A4E]/45 bg-[#E78A4E]/15 px-3 py-2.5 font-mono-tech text-xs text-[#E78A4E] transition hover:bg-[#E78A4E]/25 disabled:opacity-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Disconnect
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
