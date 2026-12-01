"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Link2,
  Pause,
  Play,
} from "lucide-react";
import type { AssignmentItem, ReminderItem } from "@/lib/types";

interface TickerCarouselProps {
  connected: boolean;
  earliestAssignment: AssignmentItem | null;
  todayReminders: ReminderItem[];
  onClickAssignment: () => void;
  onClickReminder: () => void;
  onClickConnect: () => void;
}

function formatCountdown(dueIso: string | null, nowMs: number): string {
  if (!dueIso) return "NO DEADLINE";
  if (!nowMs) return "SYNCING...";
  const diff = new Date(dueIso).getTime() - nowMs;
  if (diff <= 0) return "DUE NOW";
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}D ${String(hours).padStart(2, "0")}H ${String(mins).padStart(2, "0")}M`;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function TickerCarousel({
  connected,
  earliestAssignment,
  todayReminders,
  onClickAssignment,
  onClickReminder,
  onClickConnect,
}: TickerCarouselProps) {
  const [isPaused, setIsPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    const syncNow = () => setNowMs(Date.now());
    const initTimer = window.setTimeout(syncNow, 0);
    const timer = window.setInterval(syncNow, 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(timer);
    };
  }, []);

  const cards = useMemo(() => {
    const list: Array<{
      key: string;
      kind: "assignment" | "reminder" | "connect";
      badge: string;
      title: string;
      meta: string;
      urgent?: boolean;
      onClick: () => void;
    }> = [];

    if (earliestAssignment) {
      list.push({
        key: `assign-${earliestAssignment.id}`,
        kind: "assignment",
        badge: "NEXT DEADLINE",
        title: earliestAssignment.title,
        meta: `${earliestAssignment.course_name} • ${formatCountdown(earliestAssignment.due_iso, nowMs)}`,
        urgent: true,
        onClick: onClickAssignment,
      });
    } else if (!connected) {
      list.push({
        key: "connect-google",
        kind: "connect",
        badge: "CLASSROOM OFFLINE",
        title: "Connect Google Account to stream earliest assignment",
        meta: "Click top-right status ring or here to authorize",
        urgent: true,
        onClick: onClickConnect,
      });
    } else {
      list.push({
        key: "all-clear",
        kind: "assignment",
        badge: "CLASSROOM",
        title: "No upcoming assignments due",
        meta: "All active coursework synced",
        urgent: false,
        onClick: onClickAssignment,
      });
    }

    for (const rem of todayReminders) {
      list.push({
        key: `rem-${rem.id}`,
        kind: "reminder",
        badge: rem.completed ? "TODAY • DONE" : "TODAY REMINDER",
        title: rem.title,
        meta: `${rem.time || "ANYTIME"} • ${rem.priority.toUpperCase()}`,
        urgent: rem.priority === "urgent" && !rem.completed,
        onClick: onClickReminder,
      });
    }

    if (todayReminders.length === 0) {
      list.push({
        key: "no-rem-today",
        kind: "reminder",
        badge: "TODAY REMINDERS",
        title: "No reminders queued for today",
        meta: "Open Reminders to add tasks or import Gmail notices",
        urgent: false,
        onClick: onClickReminder,
      });
    }

    return list;
  }, [
    earliestAssignment,
    connected,
    todayReminders,
    nowMs,
    onClickAssignment,
    onClickReminder,
    onClickConnect,
  ]);

  useEffect(() => {
    if (isPaused || isHovered || isFocused || cards.length < 2) return;
    const interval = window.setInterval(() => {
      setActiveIndex((index) => (index + 1) % cards.length);
    }, 5000);

    return () => window.clearInterval(interval);
  }, [cards.length, isFocused, isHovered, isPaused]);

  const currentIndex = activeIndex % cards.length;
  const activeCard = cards[currentIndex];

  return (
    <section
      aria-label="Upcoming Deadlines and Today Reminders Carousel"
      aria-roledescription="carousel"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocusCapture={() => setIsFocused(true)}
      onBlurCapture={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
          setIsFocused(false);
        }
      }}
      className="dot-matrix-surface flex h-full min-w-0 items-center gap-3 overflow-hidden rounded-2xl px-3.5 py-2.5"
    >
      {/* Dot-matrix live status badge */}
      <div className="hidden sm:flex shrink-0 flex-col justify-center border-r border-white/10 pr-3">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#D71921] pulse-crimson" />
          <span className="font-dot text-xs tracking-widest text-white">LIVE</span>
        </div>
        <span className="font-mono-tech text-[10px] text-[#8E8E93]">
          {isPaused || isHovered || isFocused ? "PAUSED" : "ROTATING"}
        </span>
      </div>

      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          aria-label={`Ticker item ${currentIndex + 1} of ${cards.length}: ${activeCard.title}`}
          onClick={activeCard.onClick}
          className={`group flex min-w-0 flex-1 items-center gap-3 rounded-xl border px-3.5 py-2 text-left transition ${
            activeCard.urgent
              ? "border-[#D71921]/45 bg-[#D71921]/10 hover:border-[#D71921]"
              : "border-white/12 bg-black/45 hover:border-white/35"
          }`}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-black/50 text-white">
            {activeCard.kind === "assignment" && <BookOpen className="h-3.5 w-3.5" />}
            {activeCard.kind === "reminder" && <Bell className="h-3.5 w-3.5" />}
            {activeCard.kind === "connect" && <Link2 className="h-3.5 w-3.5 text-[#ff6b72]" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 font-mono-tech text-[10px] tracking-wider">
              <span className={activeCard.urgent ? "text-[#ff7379]" : "text-[#8E8E93]"}>
                {activeCard.badge}
              </span>
            </div>
            <div className="truncate text-xs font-medium text-white">{activeCard.title}</div>
            <div className="truncate font-mono-tech text-[10px] text-[#8E8E93]">
              {activeCard.meta}
            </div>
          </div>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#8E8E93] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="Previous ticker item"
            onClick={() => setActiveIndex((currentIndex - 1 + cards.length) % cards.length)}
            className="rounded-lg p-1.5 text-[#8E8E93] transition hover:bg-white/10 hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[2.5rem] text-center font-mono-tech text-[10px] text-[#8E8E93]">
            {currentIndex + 1}/{cards.length}
          </span>
          <button
            type="button"
            aria-label="Next ticker item"
            onClick={() => setActiveIndex((currentIndex + 1) % cards.length)}
            className="rounded-lg p-1.5 text-[#8E8E93] transition hover:bg-white/10 hover:text-white"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={isPaused ? "Resume ticker rotation" : "Pause ticker rotation"}
            onClick={() => setIsPaused((paused) => !paused)}
            className="rounded-lg p-1.5 text-[#8E8E93] transition hover:bg-white/10 hover:text-white"
          >
            {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </section>
  );
}
