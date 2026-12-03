"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Bell, BookOpen, Link2 } from "lucide-react";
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
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const floatScrollRef = useRef<number>(0);
  const [isPaused, setIsPaused] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);
  const dragState = useRef({ active: false, startX: 0, scrollLeft: 0, moved: 0 });

  useEffect(() => {
    const syncNow = () => setNowMs(Date.now());
    const initTimer = window.setTimeout(syncNow, 0);
    const timer = window.setInterval(syncNow, 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(timer);
    };
  }, []);

  // Seamless infinite rotating marquee loop (works regardless of item count)
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const step = (ts: number) => {
      const dt = Math.min(50, ts - lastTs);
      lastTs = ts;
      const el = scrollerRef.current;

      if (el && !isPaused && !dragState.current.active) {
        const cycleWidth = el.scrollWidth / 3;
        if (cycleWidth > 10) {
          floatScrollRef.current += (dt / 1000) * 42; // 42px/sec smooth rotation
          if (floatScrollRef.current >= cycleWidth * 2) {
            floatScrollRef.current -= cycleWidth;
          } else if (floatScrollRef.current < cycleWidth) {
            floatScrollRef.current += cycleWidth;
          }
          el.scrollLeft = floatScrollRef.current;
        }
      } else if (el) {
        floatScrollRef.current = el.scrollLeft;
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPaused]);

  const wrapManualScroll = (el: HTMLDivElement) => {
    const cycleWidth = el.scrollWidth / 3;
    if (cycleWidth <= 10) return;
    if (el.scrollLeft >= cycleWidth * 2) {
      el.scrollLeft -= cycleWidth;
    } else if (el.scrollLeft <= 2) {
      el.scrollLeft += cycleWidth;
    }
    floatScrollRef.current = el.scrollLeft;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    } else {
      el.scrollLeft += e.deltaX;
    }
    wrapManualScroll(el);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    dragState.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: el.scrollLeft,
      moved: 0,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el || !dragState.current.active) return;
    const dx = e.clientX - dragState.current.startX;
    dragState.current.moved = Math.abs(dx);
    el.scrollLeft = dragState.current.scrollLeft - dx;
    wrapManualScroll(el);
  };

  const handlePointerUp = () => {
    dragState.current.active = false;
  };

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

  return (
    <section
      aria-label="Upcoming Deadlines and Today Reminders Carousel"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => {
        setIsPaused(false);
        dragState.current.active = false;
      }}
      className="dot-matrix-surface flex h-full items-center gap-3 rounded-2xl px-3.5 py-2.5 overflow-hidden"
    >
      <div className="hidden sm:flex shrink-0 flex-col justify-center border-r border-[#D4BE98]/15 pr-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-3.5 w-3.5 items-center justify-center">
            <span
              className={`absolute inset-0 rounded-full border border-dashed border-[#E78A4E]/80 ${
                isPaused ? "" : "animate-[spin_6s_linear_infinite]"
              }`}
            />
            <span className="h-1.5 w-1.5 rounded-full bg-[#E78A4E]" />
          </span>
          <span className="font-dot text-xs tracking-widest text-[#D4BE98]">LIVE</span>
        </div>
        <span className="font-mono-tech text-[10px] text-[#9B8B70]">
          {isPaused ? "PAUSED" : "ROTATING"}
        </span>
      </div>

      <div
        ref={scrollerRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="flex flex-1 items-center overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none py-0.5"
      >
        {[0, 1, 2].map((copyIdx) => (
          <div key={copyIdx} className="flex shrink-0 items-center gap-2.5 pr-2.5">
            {cards.map((card) => (
              <button
                key={`${copyIdx}-${card.key}`}
                type="button"
                onClick={() => {
                  if (dragState.current.moved < 6) {
                    card.onClick();
                  }
                }}
                className={`group flex shrink-0 items-center gap-3 rounded-xl border px-3.5 py-2 text-left transition ${
                  card.urgent
                    ? "border-[#E78A4E]/50 bg-[#E78A4E]/10 hover:border-[#E78A4E]"
                    : "border-[#D4BE98]/14 bg-[#141617]/65 hover:border-[#D4BE98]/40"
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D4BE98]/12 bg-[#141617] text-[#D4BE98]">
                  {card.kind === "assignment" && <BookOpen className="h-3.5 w-3.5 text-[#E78A4E]" />}
                  {card.kind === "reminder" && <Bell className="h-3.5 w-3.5" />}
                  {card.kind === "connect" && <Link2 className="h-3.5 w-3.5 text-[#E78A4E]" />}
                </div>
                <div className="min-w-[190px] max-w-[270px]">
                  <div className="flex items-center gap-1.5 font-mono-tech text-[10px] tracking-wider">
                    <span className={card.urgent ? "text-[#E78A4E]" : "text-[#9B8B70]"}>
                      {card.badge}
                    </span>
                  </div>
                  <div className="truncate text-xs font-medium text-[#D4BE98]">{card.title}</div>
                  <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">{card.meta}</div>
                </div>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#9B8B70] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#E78A4E]" />
              </button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
