"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AssignmentItem, CalendarEvent, ReminderItem } from "@/lib/types";

/** One day's items, as CalendarWidget groups them. */
export interface DayItems {
  events: CalendarEvent[];
  assignments: AssignmentItem[];
  reminders: ReminderItem[];
}

interface WeekTimeGridProps {
  days: { date: Date; key: string }[];
  today: string;
  selectedDate: string;
  itemsByDate: Map<string, DayItems>;
  onSelectDate: (key: string) => void;
}

const HOUR_PX = 44;
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

type Kind = "event" | "due" | "reminder";
interface Block {
  id: string;
  title: string;
  kind: Kind;
  start: number; // minutes from midnight
  end: number;
  lane: number;
  lanes: number;
}

/** "14:30" or "2:30 PM" → minutes from midnight, or null. */
function toMinutes(t?: string | null): number | null {
  if (!t) return null;
  const m = t.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = m[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Timed items get a block; side-by-side lanes when they overlap, like a phone calendar. */
function layoutDay(items: DayItems | undefined): { timed: Block[]; allDay: { id: string; title: string; kind: Kind }[] } {
  const timed: Omit<Block, "lane" | "lanes">[] = [];
  const allDay: { id: string; title: string; kind: Kind }[] = [];
  if (!items) return { timed: [], allDay };

  for (const ev of items.events) {
    const s = toMinutes(ev.time);
    if (s === null) {
      allDay.push({ id: `e${ev.id}`, title: ev.title, kind: "event" });
      continue;
    }
    const e = toMinutes(ev.end_time);
    timed.push({ id: `e${ev.id}`, title: ev.title, kind: "event", start: s, end: e !== null && e > s ? e : s + 60 });
  }
  for (const a of items.assignments) {
    const s = toMinutes(a.due_time);
    if (s === null) allDay.push({ id: `a${a.id}`, title: a.title, kind: "due" });
    else timed.push({ id: `a${a.id}`, title: a.title, kind: "due", start: Math.max(0, s - 30), end: s });
  }
  for (const r of items.reminders) {
    if (r.completed) continue;
    const s = toMinutes(r.time);
    if (s === null) allDay.push({ id: `r${r.id}`, title: r.title, kind: "reminder" });
    else timed.push({ id: `r${r.id}`, title: r.title, kind: "reminder", start: s, end: s + 30 });
  }

  timed.sort((x, y) => x.start - y.start || y.end - x.end);
  const out: Block[] = [];
  // Group overlapping runs into clusters, then give each item the first free lane.
  let cluster: Block[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((b) => b.lane + 1));
    for (const b of cluster) out.push({ ...b, lanes });
    cluster = [];
  };
  for (const t of timed) {
    if (t.start >= clusterEnd && cluster.length) flush();
    const laneEnds: number[] = [];
    for (const b of cluster) laneEnds[b.lane] = Math.max(laneEnds[b.lane] ?? -1, b.end);
    let lane = laneEnds.findIndex((end) => end <= t.start);
    if (lane === -1) lane = laneEnds.length;
    cluster.push({ ...t, lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd, t.end);
  }
  if (cluster.length) flush();
  return { timed: out, allDay };
}

const KIND_CLASS: Record<Kind, string> = {
  event: "border-l-2 border-cos-fg bg-cos-fg/15 text-cos-fg",
  due: "border-l-2 border-cos-accent bg-cos-accent/20 text-cos-accent",
  reminder: "border-l-2 border-dashed border-cos-muted bg-cos-muted/10 text-cos-fg/85",
};

/**
 * Week view laid out like a phone or desktop calendar: the seven days run across as columns and
 * the hours of the day run down, with each timed item placed at its time. Items without a time sit
 * in an all-day row above the hours.
 */
export function WeekTimeGrid({ days, today, selectedDate, itemsByDate, onSelectDate }: WeekTimeGridProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [nowMin, setNowMin] = useState<number | null>(null);

  const layouts = useMemo(() => days.map((d) => layoutDay(itemsByDate.get(d.key))), [days, itemsByDate]);
  const hasAllDay = layouts.some((l) => l.allDay.length > 0);

  // Current-time line, updated each minute.
  useEffect(() => {
    const update = () => {
      const n = new Date();
      setNowMin(n.getHours() * 60 + n.getMinutes());
    };
    const init = window.setTimeout(update, 0);
    const t = window.setInterval(update, 60_000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(t);
    };
  }, []);

  // Open scrolled to 8 AM, or earlier if the week has something before that, not midnight.
  const firstStart = Math.min(8 * 60, ...layouts.flatMap((l) => l.timed.map((b) => b.start)));
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = Math.max(0, (firstStart / 60 - 0.5) * HOUR_PX);
  }, [firstStart, days]);

  const cols = "grid grid-cols-[2.75rem_repeat(7,minmax(0,1fr))]";

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="week-grid">
      {/* Day headers */}
      <div className={`${cols} border-b border-cos-fg/15 pb-1.5`}>
        <div />
        {days.map(({ date, key }, i) => {
          const isToday = key === today;
          const isSelected = key === selectedDate;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectDate(key)}
              className={`flex flex-col items-center gap-0.5 py-0.5 font-mono-tech transition ${
                isSelected ? "text-cos-fg" : "text-cos-muted hover:text-cos-fg"
              }`}
            >
              <span className="text-[10px] tracking-widest">{WEEKDAYS[i]}</span>
              <span
                className={`flex h-6 min-w-6 items-center justify-center px-1 text-sm tabular-nums ${
                  isToday ? "bg-cos-accent text-cos-bg font-bold" : isSelected ? "border border-cos-fg" : ""
                }`}
              >
                {date.getDate()}
              </span>
            </button>
          );
        })}
      </div>

      {/* All-day row: anything without a time */}
      {hasAllDay && (
        <div className={`${cols} border-b border-cos-fg/15 py-1`}>
          <div className="pr-1.5 pt-0.5 text-right font-mono-tech text-[9px] tracking-wider text-cos-muted">ALL DAY</div>
          {layouts.map((l, i) => (
            <div key={days[i].key} className="flex min-w-0 flex-col gap-0.5 px-0.5">
              {l.allDay.slice(0, 3).map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => onSelectDate(days[i].key)}
                  title={it.title}
                  className={`truncate px-1 py-0.5 text-left font-mono-tech text-[10px] ${KIND_CLASS[it.kind]}`}
                >
                  {it.title}
                </button>
              ))}
              {l.allDay.length > 3 && (
                <span className="px-1 font-mono-tech text-[9px] text-cos-muted">+{l.allDay.length - 3} more</span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Hours run down */}
      <div ref={scrollRef} className="slim-scroll relative min-h-0 flex-1 overflow-y-auto">
        <div className={`${cols} relative`} style={{ height: HOUR_PX * 24 }}>
          {/* Hour labels */}
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <div
                key={h}
                className="absolute right-1.5 -translate-y-1/2 font-mono-tech text-[9px] tabular-nums text-cos-muted"
                style={{ top: h * HOUR_PX }}
              >
                {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
              </div>
            ))}
          </div>

          {days.map(({ key }, i) => {
            const isToday = key === today;
            return (
              <div
                key={key}
                onClick={() => onSelectDate(key)}
                className={`relative border-l border-cos-fg/10 ${key === selectedDate ? "bg-cos-fg/[0.04]" : ""}`}
                style={{
                  backgroundImage:
                    "linear-gradient(to bottom, color-mix(in srgb, var(--cos-fg) 9%, transparent) 1px, transparent 1px)",
                  backgroundSize: `100% ${HOUR_PX}px`,
                }}
              >
                {layouts[i].timed.map((b) => {
                  const top = (b.start / 60) * HOUR_PX;
                  const height = Math.max(16, ((b.end - b.start) / 60) * HOUR_PX - 2);
                  const width = 100 / b.lanes;
                  const hh = String(Math.floor(b.start / 60)).padStart(2, "0");
                  const mm = String(b.start % 60).padStart(2, "0");
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDate(key);
                      }}
                      title={`${hh}:${mm} ${b.title}`}
                      className={`absolute overflow-hidden px-1 py-0.5 text-left font-mono-tech text-[10px] leading-tight ${KIND_CLASS[b.kind]}`}
                      style={{ top, height, left: `calc(${b.lane * width}% + 1px)`, width: `calc(${width}% - 2px)` }}
                    >
                      <span className="block truncate font-semibold">{b.title}</span>
                      {height >= 30 && <span className="block truncate opacity-70 tabular-nums">{b.kind === "due" ? `due ${String(Math.floor(b.end / 60)).padStart(2, "0")}:${String(b.end % 60).padStart(2, "0")}` : `${hh}:${mm}`}</span>}
                    </button>
                  );
                })}

                {isToday && nowMin !== null && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 z-10 h-px bg-cos-accent"
                    style={{ top: (nowMin / 60) * HOUR_PX }}
                    data-testid="now-line"
                  >
                    <span className="absolute -left-1 -top-[3px] h-[7px] w-[7px] bg-cos-accent" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
