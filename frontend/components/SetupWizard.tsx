"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Circle, ExternalLink, KeyRound, Loader2, Music2, School, Trash2, Upload, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useYouTubeMusicSignIn } from "./YouTubeMusicSignIn";
import type { SetupStatus } from "@/lib/types";

interface SetupWizardProps {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}

const LINKS = {
  newProject: "https://console.cloud.google.com/projectcreate",
  classroomApi: "https://console.cloud.google.com/apis/library/classroom.googleapis.com",
  gmailApi: "https://console.cloud.google.com/apis/library/gmail.googleapis.com",
  consent: "https://console.cloud.google.com/auth/overview",
  clients: "https://console.cloud.google.com/auth/clients",
};

function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-cos-accent underline-offset-2 hover:underline"
    >
      {children}
      <ExternalLink className="h-3 w-3" />
    </a>
  );
}

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 shrink-0">
        {done ? <CheckCircle2 className="h-4 w-4 text-cos-accent" /> : <Circle className="h-4 w-4 text-cos-muted" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-cos-fg">
          <span className="mr-1.5 font-mono-tech text-[11px] text-cos-muted">{String(n).padStart(2, "0")}</span>
          {title}
        </p>
        <div className="mt-1 text-xs leading-relaxed text-cos-muted">{children}</div>
      </div>
    </li>
  );
}

/**
 * Bring-your-own Google sign-in. Each student uses an OAuth client from their own Google Cloud
 * project, so there is no shared server or shared database, and no 100-user cap on one app.
 */
export function SetupWizard({ open, onClose, onChanged }: SetupWizardProps) {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [clientJson, setClientJson] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.getSetupStatus());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load status when opened
    void refresh();
    const id = window.setInterval(refresh, 2500); // picks up a finished browser sign-in
    return () => window.clearInterval(id);
  }, [open, refresh]);

  const saveClient = async (text: string) => {
    setBusy("client");
    setError(null);
    try {
      setStatus(await api.importOAuthClient(text));
      setClientJson("");
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : String(e));
    } finally {
      setBusy(null);
    }
  };

  const removeClient = async () => {
    setBusy("remove");
    try {
      setStatus(await api.removeOAuthClient());
      onChanged();
    } finally {
      setBusy(null);
    }
  };

  const ytm = useYouTubeMusicSignIn(async () => {
    await refresh();
    onChanged();
  });

  const connect = async (which: "google") => {
    setBusy(which);
    setError(null);
    try {
      const res = await api.loginGoogle();
      if (res.status === "error") setError(res.message);
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : String(e));
    } finally {
      setBusy(null);
      void refresh();
      onChanged();
    }
  };

  const disconnect = async (which: "google") => {
    setBusy(which);
    try {
      await api.logoutGoogle();
    } finally {
      setBusy(null);
      void refresh();
      onChanged();
    }
  };

  const clientReady = Boolean(status?.client_configured);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Set up your accounts"
            initial={{ y: 16 }}
            animate={{ y: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="slim-scroll max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-cos-fg/20 bg-cos-surface p-6 shadow-2xl"
            data-testid="setup-wizard"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-dot text-xl tracking-[0.16em] text-cos-fg">YOUR ACCOUNTS</h2>
                <p className="mt-1 max-w-lg text-xs text-cos-muted">
                  college-os runs entirely on this computer. You sign in with your own Google Cloud app, so your
                  Classroom, Gmail and YouTube data only ever goes between this machine and Google. Tokens are stored
                  encrypted here.
                </p>
              </div>
              <button type="button" onClick={onClose} aria-label="Close setup" className="rounded-full p-1.5 text-cos-muted hover:text-cos-fg">
                <X className="h-4 w-4" />
              </button>
            </div>

            <ol className="mt-5 flex flex-col gap-4">
              <Step n={1} done={clientReady} title="Create your Google Cloud app (about 10 minutes, once)">
                <p>
                  <Ext href={LINKS.newProject}>Create a project</Ext>, then enable the{" "}
                  <Ext href={LINKS.classroomApi}>Classroom API</Ext> and <Ext href={LINKS.gmailApi}>Gmail API</Ext>.
                </p>
                <p className="mt-1">
                  On the <Ext href={LINKS.consent}>OAuth consent screen</Ext> choose External and add your own email.
                  Then press <b>Publish app</b>: in Testing mode Google signs you out every 7 days. Google will show an
                  &quot;unverified app&quot; warning when you sign in; that is expected for a personal app.
                </p>
                <p className="mt-1">
                  Under <Ext href={LINKS.clients}>Clients</Ext>, create an OAuth client of type <b>Desktop app</b> and
                  download its JSON.
                </p>
              </Step>

              <Step n={2} done={clientReady} title="Add the client file">
                {clientReady ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex items-center gap-1.5 rounded-full border border-cos-fg/15 px-3 py-1 font-mono-tech text-[11px] text-cos-fg">
                      <KeyRound className="h-3 w-3 text-cos-accent" />
                      {status?.project_id || "project"} · {status?.client_id_hint}
                      {status?.client_source === "legacy-file" ? " · from api/ folder" : ""}
                    </span>
                    {status?.client_source === "imported" && (
                      <button
                        type="button"
                        onClick={removeClient}
                        disabled={busy !== null}
                        className="flex items-center gap-1 font-mono-tech text-[11px] text-cos-muted hover:text-cos-accent"
                      >
                        <Trash2 className="h-3 w-3" /> Remove
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <textarea
                      value={clientJson}
                      onChange={(e) => setClientJson(e.target.value)}
                      placeholder='Paste the JSON here, e.g. {"installed": {"client_id": "...apps.googleusercontent.com", ...}}'
                      spellCheck={false}
                      aria-label="OAuth client JSON"
                      className="h-24 w-full rounded-xl border border-cos-fg/15 bg-cos-bg p-3 font-mono-tech text-[11px] text-cos-fg outline-none focus:border-cos-accent"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!clientJson.trim() || busy !== null}
                        onClick={() => saveClient(clientJson)}
                        className="rounded-full bg-cos-accent px-4 py-1.5 font-mono-tech text-[11px] font-semibold text-cos-bg disabled:opacity-40"
                      >
                        {busy === "client" ? "SAVING…" : "SAVE CLIENT"}
                      </button>
                      <label className="flex cursor-pointer items-center gap-1.5 rounded-full border border-cos-fg/20 px-3 py-1.5 font-mono-tech text-[11px] text-cos-muted hover:text-cos-fg">
                        <Upload className="h-3 w-3" /> Choose file
                        <input
                          type="file"
                          accept="application/json,.json"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void f.text().then(saveClient);
                          }}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </Step>

              <Step n={3} done={Boolean(status?.google_connected)} title="Connect Google Classroom and Gmail">
                <AccountRow
                  icon={<School className="h-3.5 w-3.5" />}
                  connected={Boolean(status?.google_connected)}
                  label={status?.google_email || "Read-only: courses, coursework, and mail headers"}
                  disabled={!clientReady || busy !== null}
                  busy={busy === "google"}
                  onConnect={() => connect("google")}
                  onDisconnect={() => disconnect("google")}
                />
                {status?.google_last_error && (
                  <p className="mt-2 text-[11px] text-cos-accent">
                    Last sign-in failed: {status.google_last_error}. If Google said &quot;Access blocked&quot;, add this
                    account as a test user on the consent screen, or publish the app.
                  </p>
                )}
              </Step>

              <Step n={4} done={Boolean(status?.youtube_connected)} title="Sign in to YouTube Music (optional, any account)">
                <p className="mb-2">
                  Music has its own sign-in on music.youtube.com, so it can be your personal account even if
                  Classroom uses your college one. It does not need the Google Cloud app.
                </p>
                <AccountRow
                  icon={<Music2 className="h-3.5 w-3.5" />}
                  connected={Boolean(status?.youtube_connected)}
                  label={status?.youtube_channel || "Your liked songs and playlists from YouTube Music"}
                  disabled={busy !== null || ytm.busy}
                  busy={ytm.busy}
                  onConnect={() => void ytm.signIn()}
                  onDisconnect={() => void ytm.signOut()}
                />
                {status?.youtube_connected && (
                  <button
                    type="button"
                    onClick={() => void ytm.signIn()}
                    className="mt-2 font-mono-tech text-[11px] text-cos-muted underline underline-offset-4 hover:text-cos-accent"
                  >
                    Switch account
                  </button>
                )}
                {ytm.error && <p className="mt-2 text-[11px] text-cos-accent">{ytm.error}</p>}
                {ytm.dialog}
              </Step>
            </ol>

            {error && (
              <p role="alert" className="mt-4 rounded-xl border border-cos-accent/40 bg-cos-accent/10 px-3 py-2 font-mono-tech text-[11px] text-cos-accent">
                {error}
              </p>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function AccountRow(props: {
  icon: React.ReactNode;
  connected: boolean;
  label: string;
  disabled: boolean;
  busy: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cos-fg/12 bg-cos-bg/50 px-3 py-2">
      <span className="flex min-w-0 items-center gap-2 text-cos-fg">
        <span className={props.connected ? "text-emerald-400" : "text-cos-muted"}>{props.icon}</span>
        <span className="truncate font-mono-tech text-[11px]">{props.label}</span>
      </span>
      {props.connected ? (
        <button
          type="button"
          onClick={props.onDisconnect}
          disabled={props.disabled}
          className="font-mono-tech text-[11px] text-cos-muted hover:text-cos-accent disabled:opacity-40"
        >
          Disconnect
        </button>
      ) : (
        <button
          type="button"
          onClick={props.onConnect}
          disabled={props.disabled}
          className="flex items-center gap-1.5 rounded-full border border-cos-accent px-3 py-1 font-mono-tech text-[11px] text-cos-accent hover:bg-cos-accent hover:text-cos-bg disabled:opacity-40"
        >
          {props.busy && <Loader2 className="h-3 w-3 animate-spin" />}
          Sign in with Google
        </button>
      )}
    </div>
  );
}
