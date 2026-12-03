"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Braces, Check, Download, RotateCcw, Search, Shield, Upload, X } from "lucide-react";
import { useSettings } from "@/lib/settings";
import {
  CATEGORIES,
  DEFAULT_SETTINGS,
  SETTINGS,
  SettingDef,
  SettingsCategory,
  toUserJson,
} from "@/lib/settingsSchema";
import { THEMES } from "@/lib/themes";
import type { ShieldStatus } from "@/lib/api";

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
  onOpenSetup: () => void;
  initialQuery?: string;
}

function ShieldCard() {
  const [status, setStatus] = useState<ShieldStatus | null>(null);
  const bridge = typeof window !== "undefined" ? window.collegeOSDesktop : undefined;

  useEffect(() => {
    if (!bridge?.shield) return;
    let alive = true;
    const poll = () =>
      bridge.shield
        ?.status()
        .then((s) => alive && setStatus(s))
        .catch(() => {});
    void poll();
    const id = window.setInterval(poll, 2000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [bridge]);

  if (!bridge?.shield) {
    return (
      <p className="mt-2 rounded-xl border border-cos-fg/10 bg-cos-bg/50 px-3 py-2 font-mono-tech text-[11px] text-cos-muted">
        Shield runs in the desktop app. In a browser, use the browser&apos;s own blocker.
      </p>
    );
  }
  return (
    <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-cos-fg/10 bg-cos-bg/50 px-3 py-2 font-mono-tech text-[11px]">
      <span className="flex items-center gap-2 text-cos-fg">
        <Shield className="h-3.5 w-3.5 text-cos-accent" />
        {status?.enabled ? (status.mode === "lists" ? "FILTER LISTS ACTIVE" : "BASIC LIST ACTIVE") : "OFF"}
      </span>
      <span className="text-cos-muted" data-testid="shield-count">
        {status?.blockedCount ?? 0} BLOCKED THIS SESSION
      </span>
    </div>
  );
}

function Control({ def }: { def: SettingDef }) {
  const { get, set } = useSettings();
  const value = get(def.key);
  const id = `setting-${def.key}`;

  switch (def.type) {
    case "boolean":
      return (
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={Boolean(value)}
          onClick={() => set(def.key, !value)}
          className={`relative h-6 w-11 shrink-0 rounded-full border transition ${
            value ? "border-cos-accent bg-cos-accent/80" : "border-cos-fg/25 bg-cos-bg"
          }`}
        >
          <span
            className={`absolute top-0.5 h-4.5 w-4.5 rounded-full bg-cos-fg transition-all ${value ? "left-[22px]" : "left-0.5"}`}
            style={{ width: 18, height: 18 }}
          />
        </button>
      );
    case "enum":
      if (def.key === "workbench.colorTheme") {
        return (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Color theme">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={value === t.id}
                onClick={() => set(def.key, t.id)}
                className={`rounded-xl border p-2 text-left transition ${
                  value === t.id ? "border-cos-accent" : "border-cos-fg/15 hover:border-cos-fg/40"
                }`}
                title={t.description}
              >
                <div className="flex h-8 overflow-hidden rounded-lg" style={{ background: t.colors.bg }}>
                  <span className="m-1.5 h-5 w-5 rounded-full" style={{ background: t.colors.surface2 }} />
                  <span className="my-2.5 h-3 w-8 rounded-full" style={{ background: t.colors.fg }} />
                  <span className="m-2.5 h-3 w-3 rounded-full" style={{ background: t.colors.accent }} />
                </div>
                <span className="mt-1.5 block truncate font-mono-tech text-[10px] text-cos-fg">{t.label}</span>
              </button>
            ))}
          </div>
        );
      }
      return (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-labelledby={`${id}-title`}>
          {def.options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={value === o.value}
              onClick={() => set(def.key, o.value)}
              className={`rounded-full border px-3 py-1 font-mono-tech text-[11px] transition ${
                value === o.value
                  ? "border-cos-accent bg-cos-accent text-cos-bg font-semibold"
                  : "border-cos-fg/20 text-cos-muted hover:text-cos-fg"
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      );
    case "multi": {
      const arr = (value as string[]) || [];
      return (
        <div className="flex flex-wrap gap-1.5">
          {def.options.map((o) => {
            const on = arr.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                onClick={() => set(def.key, on ? arr.filter((v) => v !== o.value) : [...arr, o.value])}
                className={`flex items-center gap-1 rounded-full border px-3 py-1 font-mono-tech text-[11px] transition ${
                  on ? "border-cos-accent text-cos-fg" : "border-cos-fg/20 text-cos-muted"
                }`}
              >
                {on && <Check className="h-3 w-3 text-cos-accent" />}
                {o.label}
              </button>
            );
          })}
        </div>
      );
    }
    case "number":
      return (
        <div className="flex items-center gap-2">
          {Array.from({ length: def.max - def.min + 1 }, (_, i) => def.min + i).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={value === n}
              onClick={() => set(def.key, n)}
              className={`h-7 w-7 rounded-full border font-mono-tech text-[11px] ${
                value === n ? "border-cos-accent bg-cos-accent text-cos-bg" : "border-cos-fg/20 text-cos-muted"
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      );
    case "color":
      return (
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={def.title}
            value={(value as string) || "#e78a4e"}
            onChange={(e) => set(def.key, e.target.value)}
            className="h-8 w-10 cursor-pointer rounded border border-cos-fg/20 bg-transparent"
          />
          <input
            id={id}
            type="text"
            value={value as string}
            placeholder="theme default"
            onChange={(e) => set(def.key, e.target.value)}
            className="w-32 rounded-lg border border-cos-fg/20 bg-cos-bg px-2 py-1 font-mono-tech text-xs text-cos-fg outline-none focus:border-cos-accent"
          />
          {value ? (
            <button type="button" onClick={() => set(def.key, "")} className="text-[11px] text-cos-muted hover:text-cos-fg">
              clear
            </button>
          ) : null}
        </div>
      );
    case "string":
      return (
        <input
          id={id}
          type="text"
          value={value as string}
          placeholder={def.placeholder}
          maxLength={def.maxLength}
          onChange={(e) => set(def.key, e.target.value)}
          className="w-full max-w-md rounded-lg border border-cos-fg/20 bg-cos-bg px-3 py-1.5 font-mono-tech text-xs text-cos-fg outline-none focus:border-cos-accent"
        />
      );
  }
}

export function SettingsPanel({ open, onClose, onOpenSetup, initialQuery = "" }: SettingsPanelProps) {
  const { settings, reset, importJson } = useSettings();
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<SettingsCategory | "All">("All");
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonErrors, setJsonErrors] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync search box when opened from a command
    setQuery(initialQuery);
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SETTINGS.filter(
      (s) =>
        (category === "All" || s.category === category) &&
        (!q || s.key.toLowerCase().includes(q) || s.title.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
    );
  }, [query, category]);

  const openJson = () => {
    setJsonText(toUserJson(settings));
    setJsonErrors([]);
    setJsonMode(true);
  };

  const saveJson = () => {
    const text = jsonText.trim() || "{}";
    const errors = importJson(text);
    setJsonErrors(errors);
    if (!errors.length) setJsonMode(false);
  };

  const exportFile = () => {
    const blob = new Blob([toUserJson(settings)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "college-os-settings.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const importFile = (file: File) => {
    void file.text().then((text) => {
      setJsonText(text);
      setJsonMode(true);
      setJsonErrors(importJson(text));
    });
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Settings"
            initial={{ y: 16, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 12, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-[min(760px,92vh)] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-cos-fg/20 bg-cos-surface shadow-2xl"
            data-testid="settings-panel"
          >
            <header className="flex items-center gap-3 border-b border-cos-fg/10 px-5 py-3">
              <span className="font-dot text-lg tracking-[0.18em] text-cos-fg">SETTINGS</span>
              <div className="relative ml-2 flex-1">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cos-muted" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search settings"
                  aria-label="Search settings"
                  className="w-full rounded-full border border-cos-fg/15 bg-cos-bg py-1.5 pl-9 pr-3 font-mono-tech text-xs text-cos-fg outline-none focus:border-cos-accent"
                />
              </div>
              <button
                type="button"
                onClick={jsonMode ? () => setJsonMode(false) : openJson}
                className="flex items-center gap-1.5 rounded-full border border-cos-fg/20 px-3 py-1.5 font-mono-tech text-[11px] text-cos-muted hover:text-cos-fg"
                title="Edit settings as JSON, like VS Code's settings.json"
              >
                <Braces className="h-3.5 w-3.5" /> {jsonMode ? "UI" : "JSON"}
              </button>
              <button type="button" onClick={onClose} aria-label="Close settings" className="rounded-full p-1.5 text-cos-muted hover:text-cos-fg">
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="flex min-h-0 flex-1">
              <nav className="hidden w-48 shrink-0 flex-col gap-0.5 border-r border-cos-fg/10 p-3 sm:flex">
                {(["All", ...CATEGORIES] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setCategory(c);
                      setJsonMode(false);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-left font-mono-tech text-xs transition ${
                      category === c ? "bg-cos-fg/10 text-cos-fg" : "text-cos-muted hover:text-cos-fg"
                    }`}
                  >
                    {c === "All" ? "Commonly used" : c}
                  </button>
                ))}
                <div className="mt-auto flex flex-col gap-1 border-t border-cos-fg/10 pt-3">
                  <button type="button" onClick={onOpenSetup} className="rounded-lg px-3 py-1.5 text-left font-mono-tech text-xs text-cos-muted hover:text-cos-fg">
                    Accounts &amp; setup
                  </button>
                  <button type="button" onClick={exportFile} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-left font-mono-tech text-xs text-cos-muted hover:text-cos-fg">
                    <Download className="h-3 w-3" /> Export
                  </button>
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono-tech text-xs text-cos-muted hover:text-cos-fg">
                    <Upload className="h-3 w-3" /> Import
                    <input
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])}
                    />
                  </label>
                </div>
              </nav>

              <div className="slim-scroll min-w-0 flex-1 overflow-y-auto p-5">
                {jsonMode ? (
                  <div className="flex h-full flex-col gap-3">
                    <p className="font-mono-tech text-[11px] text-cos-muted">
                      settings.json: only values that differ from the defaults. Unknown keys and bad values are rejected.
                    </p>
                    <textarea
                      value={jsonText}
                      onChange={(e) => setJsonText(e.target.value)}
                      spellCheck={false}
                      aria-label="Settings JSON"
                      className="min-h-[320px] flex-1 rounded-xl border border-cos-fg/15 bg-cos-bg p-4 font-mono-tech text-xs leading-relaxed text-cos-fg outline-none focus:border-cos-accent"
                    />
                    {jsonErrors.length > 0 && (
                      <ul className="rounded-xl border border-cos-accent/40 bg-cos-accent/10 p-3 font-mono-tech text-[11px] text-cos-accent">
                        {jsonErrors.map((e) => (
                          <li key={e}>{e}</li>
                        ))}
                      </ul>
                    )}
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={saveJson}
                        className="rounded-full bg-cos-accent px-4 py-1.5 font-mono-tech text-xs font-semibold text-cos-bg"
                      >
                        SAVE JSON
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col divide-y divide-cos-fg/8">
                    {filtered.length === 0 && (
                      <p className="py-10 text-center font-mono-tech text-xs text-cos-muted">No settings match “{query}”.</p>
                    )}
                    {filtered.map((def) => {
                      const modified = JSON.stringify(settings[def.key]) !== JSON.stringify(DEFAULT_SETTINGS[def.key]);
                      return (
                        <div key={def.key} className="group flex flex-col gap-2 py-4" data-setting={def.key}>
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <p id={`setting-${def.key}-title`} className="text-sm text-cos-fg">
                                {modified && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-cos-accent align-middle" title="Modified" />}
                                <span className="text-cos-muted">{def.category}: </span>
                                <span className="font-semibold">{def.title}</span>
                              </p>
                              <p className="mt-0.5 text-xs text-cos-muted">{def.description}</p>
                              <p className="mt-0.5 font-mono-tech text-[10px] text-cos-muted/60">{def.key}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              {modified && (
                                <button
                                  type="button"
                                  onClick={() => reset(def.key)}
                                  title="Reset to default"
                                  aria-label={`Reset ${def.title}`}
                                  className="rounded-full p-1 text-cos-muted opacity-0 transition group-hover:opacity-100 hover:text-cos-fg"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {def.type === "boolean" && <Control def={def} />}
                            </div>
                          </div>
                          {def.type !== "boolean" && <Control def={def} />}
                          {def.key === "privacy.shield" && <ShieldCard />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
