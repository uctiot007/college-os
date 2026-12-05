"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { DEFAULT_SETTINGS, SettingValue, SettingsState, coerce, getDef, parseSettingsJson } from "./settingsSchema";
import { getTheme, isHexColor } from "./themes";

const STORAGE_KEY = "college-os.settings.v1";

interface SettingsContextValue {
  settings: SettingsState;
  get: <T extends SettingValue>(key: string) => T;
  set: (key: string, value: SettingValue) => void;
  reset: (key: string) => void;
  replaceAll: (next: SettingsState) => void;
  importJson: (text: string) => string[];
  /** Temporarily show a theme without saving it (theme quick-pick hover). */
  previewTheme: (id: string | null) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

// Bumped when a default changes in a way saved settings should pick up once.
const MIGRATION_KEY = "college-os.settings-migration";
const MIGRATION = 3; // 2: glass blur became opt-in. 3: the Terminal look became the default.

function loadStored(): SettingsState {
  if (typeof window === "undefined") return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(MIGRATION_KEY, String(MIGRATION));
      return { ...DEFAULT_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: SettingsState = { ...DEFAULT_SETTINGS };
    for (const [k, v] of Object.entries(parsed)) {
      const def = getDef(k);
      const clean = def ? coerce(def, v) : undefined;
      if (clean !== undefined) out[k] = clean;
    }
    if (Number(window.localStorage.getItem(MIGRATION_KEY) || 0) < MIGRATION) {
      // Saved settings store every value, so older copies still carry the old defaults.
      // Switch them over once; changing them back afterwards sticks.
      out["workbench.glass"] = false; // 2: glass blur became opt-in
      out["workbench.colorTheme"] = DEFAULT_SETTINGS["workbench.colorTheme"]; // 3: Terminal look
      window.localStorage.setItem(MIGRATION_KEY, String(MIGRATION));
    }
    return out;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function applySettingsToDocument(settings: SettingsState, themeOverride?: string | null) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const theme = getTheme(themeOverride || (settings["workbench.colorTheme"] as string));
  const accentOverride = settings["workbench.accentColor"] as string;
  const accent = isHexColor(accentOverride) ? accentOverride : theme.colors.accent;
  const accentHi = isHexColor(accentOverride) ? accentOverride : theme.colors.accentHi;
  const vars: Record<string, string> = {
    "--cos-bg": theme.colors.bg,
    "--cos-surface": theme.colors.surface,
    "--cos-surface2": theme.colors.surface2,
    "--cos-fg": theme.colors.fg,
    "--cos-muted": theme.colors.muted,
    "--cos-accent": accent,
    "--cos-accent-hi": accentHi,
    // "none", not blur(0px): a zero blur still makes the browser composite a filter layer.
    "--cos-backdrop": settings["workbench.glass"] ? "blur(14px)" : "none",
  };
  const font = settings["workbench.headingFont"];
  vars["--cos-heading-font"] =
    font === "sans" ? "var(--font-sans), system-ui, sans-serif" : font === "mono" ? "var(--font-mono), monospace" : "var(--font-dot), monospace";
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.style.colorScheme = theme.scheme;
  root.classList.toggle("dark", theme.scheme === "dark");
  root.dataset.cosTheme = theme.id;
  root.dataset.cosBg = String(settings["workbench.background"]);
  root.dataset.cosMotion = String(settings["workbench.motion"]);
  root.dataset.cosCorners = String(settings["workbench.cornerStyle"]);
  root.dataset.cosDensity = String(settings["workbench.density"]);
  root.dataset.cosStyle = "terminal";
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<SettingsState>(DEFAULT_SETTINGS);
  const [preview, setPreview] = useState<string | null>(null);
  const loaded = useRef(false);

  // Load after mount (localStorage is client-only).
  useEffect(() => {
    const stored = loadStored();
    loaded.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from localStorage
    setSettings(stored);
  }, []);

  useEffect(() => {
    applySettingsToDocument(settings, preview);
  }, [settings, preview]);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // storage full or disabled: settings still apply for this session
    }
  }, [settings]);

  // Mail filter lives in the backend (it runs the Gmail search). Debounced sync.
  const mailQuery = settings["mail.query"] as string;
  const mailDomain = settings["mail.collegeDomain"] as string;
  useEffect(() => {
    if (!loaded.current) return;
    const t = window.setTimeout(() => {
      void api.putBackendSettings({ gmail_query: mailQuery, college_domain: mailDomain }).catch(() => {});
    }, 600);
    return () => window.clearTimeout(t);
  }, [mailQuery, mailDomain]);

  // Shield lives in the desktop shell.
  const shieldOn = settings["privacy.shield"] as boolean;
  useEffect(() => {
    if (!loaded.current) return;
    const bridge = typeof window !== "undefined" ? window.collegeOSDesktop : undefined;
    void bridge?.shield?.setEnabled(shieldOn).catch(() => {});
  }, [shieldOn]);

  const set = useCallback((key: string, value: SettingValue) => {
    const def = getDef(key);
    if (!def) return;
    const clean = coerce(def, value);
    if (clean === undefined) return;
    setSettings((prev) => ({ ...prev, [key]: clean }));
  }, []);

  const reset = useCallback((key: string) => {
    setSettings((prev) => ({ ...prev, [key]: DEFAULT_SETTINGS[key] }));
  }, []);

  const replaceAll = useCallback((next: SettingsState) => setSettings({ ...DEFAULT_SETTINGS, ...next }), []);

  const importJson = useCallback((text: string) => {
    const { settings: parsed, errors } = parseSettingsJson(text);
    if (parsed) setSettings(parsed);
    return errors;
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      get: <T extends SettingValue>(key: string) => (settings[key] ?? DEFAULT_SETTINGS[key]) as T,
      set,
      reset,
      replaceAll,
      importJson,
      previewTheme: setPreview,
    }),
    [settings, set, reset, replaceAll, importJson]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used inside SettingsProvider");
  return ctx;
}
