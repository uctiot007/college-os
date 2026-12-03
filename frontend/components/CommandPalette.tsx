"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  BookOpen,
  Calendar,
  Compass,
  Disc3,
  KeyRound,
  LayoutGrid,
  Link2,
  Palette,
  Play,
  Search,
  Settings2,
  Shield,
  Sparkles,
  Type,
} from "lucide-react";
import { useSettings } from "@/lib/settings";
import { THEMES } from "@/lib/themes";
import type { DashboardData, ViewMode } from "@/lib/types";
import { useMusic } from "./MusicContext";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: ViewMode) => void;
  onOpenAuth: () => void;
  onOpenSettings: (query?: string) => void;
  onOpenSetup: () => void;
  data: DashboardData | null;
}

type Mode = "commands" | "themes";

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onOpenAuth,
  onOpenSettings,
  onOpenSetup,
  data,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [mode, setMode] = useState<Mode>("commands");
  const { isPlaying, togglePlay, nextTrack, nowPlayingTitle } = useMusic();
  const { get, set, previewTheme } = useSettings();

  const handleClose = () => {
    setQuery("");
    setActiveIndex(0);
    setMode("commands");
    previewTheme(null);
    onClose();
  };

  const enterThemeMode = () => {
    setMode("themes");
    setQuery("");
    const current = THEMES.findIndex((t) => t.id === get<string>("workbench.colorTheme"));
    setActiveIndex(Math.max(0, current));
  };

  const actions = useMemo(() => {
    if (mode === "themes") {
      const q = query.trim().toLowerCase();
      return THEMES.filter((t) => !q || t.label.toLowerCase().includes(q)).map((t) => ({
        id: `theme-${t.id}`,
        label: t.label,
        hint: t.scheme.toUpperCase(),
        icon: Palette,
        themeId: t.id,
        keepOpen: false,
        run: () => {
          set("workbench.colorTheme", t.id);
          previewTheme(null);
        },
      }));
    }
    const base: {
      id: string;
      label: string;
      hint: string;
      icon: React.ComponentType<{ className?: string }>;
      themeId?: string;
      keepOpen?: boolean;
      run: () => void;
    }[] = [
      {
        id: "nav-overview",
        label: "Go to Calendar Overview",
        hint: "HOME",
        icon: Calendar,
        run: () => onNavigate("overview"),
      },
      {
        id: "nav-coursework",
        label: "Open Coursework (Google Classroom)",
        hint: `${data?.counts.courses ?? 0} COURSES`,
        icon: BookOpen,
        run: () => onNavigate("coursework"),
      },
      {
        id: "nav-hobbies",
        label: "Open Hobbies & Personal Projects",
        hint: `${data?.counts.hobbies ?? 0} ACTIVE`,
        icon: Compass,
        run: () => onNavigate("hobbies"),
      },
      {
        id: "nav-reminders",
        label: "Open Reminders & College Gmail",
        hint: `${data?.counts.active_reminders ?? 0} OPEN`,
        icon: Bell,
        run: () => onNavigate("reminders"),
      },
      {
        id: "nav-music",
        label: "Open Music",
        hint: isPlaying ? nowPlayingTitle : "",
        icon: Disc3,
        run: () => onNavigate("music"),
      },
      {
        id: "music-toggle",
        label: isPlaying ? "Pause Audio" : `Play ${nowPlayingTitle}`,
        hint: "AUDIO",
        icon: Play,
        run: () => togglePlay(),
      },
      {
        id: "music-next",
        label: "Skip to Next Track",
        hint: "AUDIO",
        icon: Sparkles,
        run: () => nextTrack(),
      },
      {
        id: "auth-modal",
        label: data?.auth.connected
          ? "Manage Google Connection / Refresh Sync"
          : "Connect Google Account (OAuth)",
        hint: data?.auth.connected ? "CONNECTED" : "OFFLINE",
        icon: Link2,
        run: () => onOpenAuth(),
      },
      {
        id: "pref-theme",
        label: "Preferences: Color Theme",
        hint: "THEME",
        icon: Palette,
        keepOpen: true,
        run: () => enterThemeMode(),
      },
      {
        id: "pref-settings",
        label: "Preferences: Open Settings",
        hint: "CMD+,",
        icon: Settings2,
        run: () => onOpenSettings(),
      },
      {
        id: "pref-layout",
        label: `Overview: Switch to ${get<string>("overview.layout") === "constellation" ? "Classic" : "Constellation"} Layout`,
        hint: "LAYOUT",
        icon: LayoutGrid,
        run: () =>
          set("overview.layout", get<string>("overview.layout") === "constellation" ? "classic" : "constellation"),
      },
      {
        id: "pref-font",
        label: "Preferences: Heading Font",
        hint: "FONT",
        icon: Type,
        run: () => onOpenSettings("font"),
      },
      {
        id: "pref-shield",
        label: `Shield: Turn ${get<boolean>("privacy.shield") ? "Off" : "On"} Ad & Tracker Blocking`,
        hint: "PRIVACY",
        icon: Shield,
        run: () => set("privacy.shield", !get<boolean>("privacy.shield")),
      },
      {
        id: "setup-accounts",
        label: "Accounts: Set Up Google App / YouTube Music",
        hint: "SETUP",
        icon: KeyRound,
        run: () => onOpenSetup(),
      },
    ];

    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, query, data, isPlaying, nowPlayingTitle, onNavigate, togglePlay, nextTrack, onOpenAuth, onOpenSettings, onOpenSetup, get, set]);

  // Live preview while arrowing through themes, like VS Code.
  const activeThemeId = mode === "themes" ? actions[activeIndex]?.themeId : undefined;
  useEffect(() => {
    if (mode === "themes" && activeThemeId) previewTheme(activeThemeId);
  }, [mode, activeThemeId, previewTheme]);

  const runItem = (item: (typeof actions)[number]) => {
    item.run();
    if (!item.keepOpen) handleClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % Math.max(1, actions.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + actions.length) % Math.max(1, actions.length));
    } else if (e.key === "Enter" && actions[activeIndex]) {
      e.preventDefault();
      runItem(actions[activeIndex]);
    } else if (e.key === "Escape") {
      if (mode === "themes") {
        previewTheme(null);
        setMode("commands");
        setActiveIndex(0);
      } else handleClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          data-overlay="command-palette"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleClose}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 pt-24 px-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.97 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-cos-fg/20 bg-cos-surface shadow-[0_30px_90px_rgba(0,0,0,0.9)]"
          >
            <div className="flex items-center gap-3 border-b border-cos-fg/15 px-4 py-3.5">
              <Search className="h-4 w-4 text-cos-muted" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                placeholder={mode === "themes" ? "Select Color Theme (↑↓ to preview)" : "Jump to view, change theme, control audio..."}
                aria-label="Command"
                className="w-full bg-transparent text-sm text-cos-fg placeholder-cos-muted outline-none"
              />
              <span className="rounded border border-cos-fg/20 px-1.5 py-0.5 font-mono-tech text-[10px] text-cos-muted">
                ESC
              </span>
            </div>

            <div className="max-h-80 overflow-y-auto slim-scroll p-2">
              {actions.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => runItem(item)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                      active
                        ? "bg-cos-fg/12 text-cos-fg"
                        : "text-cos-fg/80 hover:bg-cos-fg/5"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon
                        className={`h-4 w-4 ${active ? "text-cos-accent" : "text-cos-muted"}`}
                      />
                      <span className="text-sm">{item.label}</span>
                    </div>
                    <span className="font-mono-tech text-[10px] text-cos-muted">
                      {item.hint}
                    </span>
                  </button>
                );
              })}

              {actions.length === 0 && (
                <div className="py-8 text-center font-mono-tech text-xs text-cos-muted">
                  NO MATCHING COMMANDS
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
