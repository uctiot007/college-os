"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Disc3, X } from "lucide-react";
import { api } from "@/lib/api";
import type { MusicAuthStatus } from "@/lib/types";

/**
 * Sign in to YouTube Music with any Google account (it does not have to be the Classroom one).
 * Desktop app: opens a Google sign-in window that lands on music.youtube.com.
 * Browser: paste the Cookie header from a signed-in music.youtube.com tab.
 */
export function useYouTubeMusicSignIn(onChanged: (status: MusicAuthStatus | null) => void | Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);

  const signIn = async () => {
    setError(null);
    const bridge = typeof window !== "undefined" ? window.collegeOSDesktop : undefined;
    if (!bridge?.ytMusic) {
      setPasteOpen(true);
      return;
    }
    setBusy(true);
    try {
      const res = await bridge.ytMusic.signIn();
      if (res.ok) await onChanged(res.status ?? null);
      else if (!res.cancelled) setError(res.message || "YouTube Music sign-in failed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "YouTube Music sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setError(null);
    try {
      await onChanged(await api.logoutMusic());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign out of YouTube Music.");
    }
  };

  const dialog = (
    <CookiePasteDialog
      open={pasteOpen}
      onClose={() => setPasteOpen(false)}
      onSignedIn={async (st) => {
        setPasteOpen(false);
        await onChanged(st);
      }}
    />
  );

  return { signIn, signOut, busy, error, dialog };
}

function CookiePasteDialog({
  open,
  onClose,
  onSignedIn,
}: {
  open: boolean;
  onClose: () => void;
  onSignedIn: (st: MusicAuthStatus) => void | Promise<void>;
}) {
  const [cookie, setCookie] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const st = await api.signInMusicWithCookie(cookie);
      setCookie("");
      await onSignedIn(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.form
            role="dialog"
            aria-label="Sign in to YouTube Music"
            onSubmit={submit}
            onClick={(e) => e.stopPropagation()}
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 16, opacity: 0 }}
            className="w-full max-w-lg rounded-3xl border border-cos-fg/15 bg-cos-surface p-6 text-cos-fg shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Disc3 className="h-4 w-4 text-cos-accent" />
                <h2 className="font-dot text-lg">Sign in to YouTube Music</h2>
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-cos-muted hover:text-cos-fg">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-cos-muted">
              The desktop app opens a sign-in window for this. In the browser version, copy your session from
              YouTube Music. Any Google account works; it does not have to be your college one.
            </p>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-cos-fg/85">
              <li>
                Open <span className="font-mono-tech">music.youtube.com</span> in this browser and sign in with your music account.
              </li>
              <li>Open DevTools (Cmd+Option+I), go to Network, and reload the page.</li>
              <li>
                Click any request to <span className="font-mono-tech">music.youtube.com</span>, find{" "}
                <span className="font-mono-tech">Cookie</span> under Request Headers, and copy its whole value.
              </li>
            </ol>
            <textarea
              aria-label="Cookie header"
              value={cookie}
              onChange={(e) => setCookie(e.target.value)}
              placeholder="SID=…; HSID=…; SAPISID=…"
              rows={4}
              className="mt-3 w-full rounded-xl border border-cos-fg/15 bg-cos-bg/70 p-3 font-mono-tech text-[11px] text-cos-fg outline-none focus:border-cos-accent"
            />
            <p className="mt-2 text-[11px] text-cos-muted">
              Stored encrypted on this computer and only ever sent to music.youtube.com.
            </p>
            {error && <p className="mt-2 text-xs text-cos-accent">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-xl px-3 py-2 text-xs text-cos-muted hover:text-cos-fg">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || cookie.trim().length < 10}
                className="rounded-xl border border-cos-accent/50 bg-cos-accent/15 px-4 py-2 font-mono-tech text-[11px] uppercase text-cos-accent disabled:opacity-40"
              >
                {busy ? "Checking…" : "Sign in"}
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
