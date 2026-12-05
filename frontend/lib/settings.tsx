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

function loadStored(): SettingsState {
  if (typeof window === "undefined") return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: SettingsState = { ...DEFAULT_SETTINGS };
    for (const [k, v] of Object.entries(parsed)) {
      const def = getDef(k);
      const clean = def ? coerce(def, v) : undefined;
      if (clean !== undefined) out[k] = clean;
    }
    // Settings saved before the Terminal style existed: switch them over once, so the new
    // look shows up. Picking another theme or "Classic" afterwards sticks.
    if (!("workbench.uiStyle" in parsed)) out["workbench.colorTheme"] = DEFAULT_SETTINGS["workbench.colorTheme"];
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
    "--cos-blur": settings["workbench.glass"] ? "14px" : "0px",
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
  root.dataset.cosStyle = String(settings["workbench.uiStyle"]);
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
