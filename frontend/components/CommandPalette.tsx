"use client";

import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  BookOpen,
  Calendar,
  Compass,
  Disc3,
  Link2,
  Play,
  Search,
  Sparkles,
} from "lucide-react";
import type { DashboardData, ViewMode } from "@/lib/types";
import { useMusic } from "./MusicContext";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: ViewMode) => void;
  onOpenAuth: () => void;
  data: DashboardData | null;
}

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onOpenAuth,
  data,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const { isPlaying, togglePlay, nextTrack, nowPlayingTitle } = useMusic();

  const handleClose = () => {
    setQuery("");
    setActiveIndex(0);
    onClose();
  };

  const actions = useMemo(() => {
    const base = [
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
        label: "Open Limusic Studio",
        hint: isPlaying ? nowPlayingTitle : "LIMUSIC",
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
    ];

    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q)
    );
  }, [query, data, isPlaying, nowPlayingTitle, onNavigate, togglePlay, nextTrack, onOpenAuth]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % Math.max(1, actions.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + actions.length) % Math.max(1, actions.length));
    } else if (e.key === "Enter" && actions[activeIndex]) {
      e.preventDefault();
      actions[activeIndex].run();
      handleClose();
    } else if (e.key === "Escape") {
      handleClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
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
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#D4BE98]/20 bg-[#191C1E] shadow-[0_30px_90px_rgba(0,0,0,0.9)]"
          >
            <div className="flex items-center gap-3 border-b border-[#D4BE98]/15 px-4 py-3.5">
              <Search className="h-4 w-4 text-[#9B8B70]" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                placeholder="Jump to view, control audio, or sync Google..."
                className="w-full bg-transparent text-sm text-[#D4BE98] placeholder-[#9B8B70] outline-none"
              />
              <span className="rounded border border-[#D4BE98]/20 px-1.5 py-0.5 font-mono-tech text-[10px] text-[#9B8B70]">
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
                    onClick={() => {
                      item.run();
                      handleClose();
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                      active
                        ? "bg-[#D4BE98]/12 text-[#D4BE98]"
                        : "text-[#D4BE98]/80 hover:bg-[#D4BE98]/5"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon
                        className={`h-4 w-4 ${active ? "text-[#E78A4E]" : "text-[#9B8B70]"}`}
                      />
                      <span className="text-sm">{item.label}</span>
                    </div>
                    <span className="font-mono-tech text-[10px] text-[#9B8B70]">
                      {item.hint}
                    </span>
                  </button>
                );
              })}

              {actions.length === 0 && (
                <div className="py-8 text-center font-mono-tech text-xs text-[#9B8B70]">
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
