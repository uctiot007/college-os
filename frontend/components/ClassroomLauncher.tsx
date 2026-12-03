"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink, GraduationCap } from "lucide-react";

export interface ClassroomOpenResult {
  mode: "app" | "browser";
  browser: string | null;
  url: string;
}

/**
 * Full Google Classroom. Google blocks sign-in inside embedded app windows, so Classroom opens in
 * your own browser: the desktop app uses Chrome/Edge/Brave as an app-style window if installed
 * (its own window, no tabs or address bar), otherwise your default browser.
 */
export function ClassroomLauncher({ openUrl, onOpened }: { openUrl?: string | null; onOpened?: () => void }) {
  const bridge = typeof window !== "undefined" ? window.collegeOSDesktop?.classroom : undefined;
  const [last, setLast] = useState<ClassroomOpenResult | null>(null);

  const open = async (url?: string) => {
    if (bridge) setLast(await bridge.open(url));
    else window.open(url || "https://classroom.google.com/", "_blank", "noopener,noreferrer");
  };

  // "Open in Classroom" from an assignment card.
  useEffect(() => {
    if (!openUrl) return;
    const go = async () => {
      if (bridge) setLast(await bridge.open(openUrl));
      else window.open(openUrl, "_blank", "noopener,noreferrer");
      onOpened?.();
    };
    void go();
  }, [openUrl, bridge, onOpened]);

  return (
    <div className="dot-matrix-surface flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl p-8 text-center" data-testid="classroom-launcher">
      <GraduationCap className="h-8 w-8 text-cos-accent" />
      <h2 className="font-dot text-xl tracking-wider text-cos-fg">FULL CLASSROOM</h2>
      <p className="max-w-md text-sm text-cos-muted">
        {bridge
          ? "Opens the real Google Classroom in its own window, using your Chrome or Edge if you have it, so you stay signed in with your normal account and every feature works."
          : "Opens the real Google Classroom in a new tab, signed in with your normal browser account."}
      </p>
      <button
        type="button"
        onClick={() => void open()}
        className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-cos-accent px-4 py-2 font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-cos-bg hover:bg-cos-accent-hi"
      >
        Open Google Classroom <ExternalLink className="h-3 w-3" />
      </button>
      {last && (
        <p className="font-mono-tech text-[10px] text-cos-muted" role="status">
          {last.mode === "app" ? `Opened in a ${last.browser} app window.` : "Opened in your default browser."}
        </p>
      )}
      <p className="max-w-sm text-[11px] text-cos-muted/80">
        Google doesn&apos;t allow signing in inside embedded app windows, which is why Classroom
        isn&apos;t drawn inside this page.
      </p>
    </div>
  );
}
