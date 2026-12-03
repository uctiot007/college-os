"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, GraduationCap, Home, LogOut, RotateCw } from "lucide-react";

export interface ClassroomState {
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  visible?: boolean;
}

/**
 * The real Google Classroom, inside the app. In the desktop app a native, sandboxed view with its
 * own Google sign-in is laid exactly over the box below; everything Classroom can do works because
 * it is Classroom. Browsers block embedding classroom.google.com, so there it opens in a new tab.
 */
export function ClassroomEmbed({ openUrl, onOpened }: { openUrl?: string | null; onOpened?: () => void }) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<ClassroomState | null>(null);
  const bridge = typeof window !== "undefined" ? window.collegeOSDesktop?.classroom : undefined;

  // Keep the native view glued to the slot, and step aside whenever a dialog or popover is open
  // (a native view always paints above the page, so it would cover them).
  useEffect(() => {
    const slot = slotRef.current;
    if (!bridge || !slot) return;
    let raf = 0;
    let last = "";
    const tick = () => {
      const r = slot.getBoundingClientRect();
      const covered = Boolean(document.querySelector('[role="dialog"], [data-overlay]'));
      const key = covered || r.width < 2 || r.height < 2 ? "hidden" : `${Math.round(r.left)}|${Math.round(r.top)}|${Math.round(r.width)}|${Math.round(r.height)}`;
      if (key !== last) {
        last = key;
        if (key === "hidden") void bridge.hide();
        else void bridge.show({ x: r.left, y: r.top, width: r.width, height: r.height });
      }
      raf = window.requestAnimationFrame(tick);
    };
    tick();
    const off = bridge.onState((st) => setState(st));
    void bridge.state().then((st) => st && setState(st));
    return () => {
      window.cancelAnimationFrame(raf);
      off();
      void bridge.hide();
    };
  }, [bridge]);

  // "Open in Classroom" from an assignment card.
  useEffect(() => {
    if (!openUrl) return;
    if (bridge) void bridge.load(openUrl);
    else window.open(openUrl, "_blank", "noopener,noreferrer");
    onOpened?.();
  }, [openUrl, bridge, onOpened]);

  if (!bridge) {
    return (
      <div className="dot-matrix-surface flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl p-8 text-center" data-testid="classroom-web-fallback">
        <GraduationCap className="h-8 w-8 text-cos-accent" />
        <h2 className="font-dot text-xl tracking-wider text-cos-fg">FULL CLASSROOM</h2>
        <p className="max-w-md text-sm text-cos-muted">
          In the desktop app, the real Google Classroom opens right here with its own sign-in, so you can
          submit work, comment and open Docs without leaving college-os. Browsers don&apos;t allow
          Classroom to be embedded, so in this version it opens in a new tab.
        </p>
        <a
          href="https://classroom.google.com/"
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-cos-accent px-4 py-2 font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-cos-bg hover:bg-cos-accent-hi"
        >
          Open Google Classroom <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    );
  }

  const tool =
    "flex h-7 w-7 items-center justify-center rounded-full border border-cos-fg/15 text-cos-muted transition hover:border-cos-accent/60 hover:text-cos-fg disabled:opacity-30";
  const host = (() => {
    try {
      return state?.url ? new URL(state.url).hostname : "classroom.google.com";
    } catch {
      return "classroom.google.com";
    }
  })();

  return (
    <div className="dot-matrix-surface flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl" data-testid="classroom-embed">
      <div className="flex items-center gap-1.5 border-b border-cos-fg/12 px-3 py-2">
        <button type="button" className={tool} aria-label="Back" disabled={!state?.canGoBack} onClick={() => void bridge.nav("back")}>
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={tool} aria-label="Forward" disabled={!state?.canGoForward} onClick={() => void bridge.nav("forward")}>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={tool} aria-label="Reload" onClick={() => void bridge.nav("reload")}>
          <RotateCw className={`h-3.5 w-3.5 ${state?.loading ? "animate-spin" : ""}`} />
        </button>
        <button type="button" className={tool} aria-label="Classroom home" onClick={() => void bridge.nav("home")}>
          <Home className="h-3.5 w-3.5" />
        </button>
        <div className="mx-2 flex min-w-0 flex-1 items-center gap-2 rounded-full border border-cos-fg/12 bg-cos-bg/60 px-3 py-1">
          <span className={`glyph-dot ${state?.loading ? "" : ""}`} data-on={!state?.loading} />
          <span className="truncate font-mono-tech text-[10px] text-cos-muted" title={state?.url}>
            {host}
            {state?.title ? ` · ${state.title}` : ""}
          </span>
        </div>
        <button type="button" className={tool} aria-label="Open in browser" onClick={() => void bridge.nav("external")}>
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          className={tool}
          aria-label="Sign out of embedded Classroom"
          title="Sign out (to switch account)"
          onClick={() => void bridge.signOut()}
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
      {/* The native Classroom view is placed exactly over this box. */}
      <div ref={slotRef} className="relative min-h-0 flex-1 bg-white/[0.02]" data-testid="classroom-slot">
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono-tech text-[11px] text-cos-muted">
          LOADING CLASSROOM…
        </div>
      </div>
    </div>
  );
}
