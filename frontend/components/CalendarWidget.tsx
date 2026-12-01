"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, MapPin, Plus, Trash2, X } from "lucide-react";
import type { AssignmentItem, CalendarEvent, ReminderItem } from "@/lib/types";

interface CalendarWidgetProps {
  today: string;
  events: CalendarEvent[];
  assignments: AssignmentItem[];
  reminders: ReminderItem[];
  onCreateEvent: (payload: Omit<CalendarEvent, "id" | "created_at">) => Promise<void>;
  onDeleteEvent: (id: number) => Promise<void>;
  onJumpToCoursework: () => void;
}

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function CalendarWidget({
  today,
  events,
  assignments,
  reminders,
  onCreateEvent,
  onDeleteEvent,
  onJumpToCoursework,
}: CalendarWidgetProps) {
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [cursorMonth, setCursorMonth] = useState<Date>(() => {
    const d = parseDateKey(today);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [gridMode, setGridMode] = useState<"month" | "week">("month");
  const [showAddForm, setShowAddForm] = useState(false);

  // Inline event form state
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("10:00");
  const [category, setCategory] = useState<CalendarEvent["category"]>("lecture");
  const [location, setLocation] = useState("");
  const [saving, setSaving] = useState(false);

  // Index items by YYYY-MM-DD
  const itemsByDate = useMemo(() => {
    const map = new Map<
      string,
      {
        events: CalendarEvent[];
        assignments: AssignmentItem[];
        reminders: ReminderItem[];
      }
    >();

    const ensure = (dateKey: string) => {
      if (!map.has(dateKey)) {
        map.set(dateKey, { events: [], assignments: [], reminders: [] });
      }
      return map.get(dateKey)!;
    };

    for (const ev of events) {
      ensure(ev.date).events.push(ev);
    }
    for (const a of assignments) {
      if (a.due_date) ensure(a.due_date).assignments.push(a);
    }
    for (const r of reminders) {
      ensure(r.date).reminders.push(r);
    }
    return map;
  }, [events, assignments, reminders]);

  // Build calendar cells
  const cells = useMemo(() => {
    if (gridMode === "week") {
      const sel = parseDateKey(selectedDate);
      const start = new Date(sel);
      start.setDate(sel.getDate() - sel.getDay());
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return { date: d, key: toDateKey(d), inCurrentMonth: true };
      });
    }

    const year = cursorMonth.getFullYear();
    const month = cursorMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const gridStart = new Date(year, month, 1 - startOffset);

    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      return {
        date: d,
        key: toDateKey(d),
        inCurrentMonth: d.getMonth() === month,
      };
    });
  }, [cursorMonth, gridMode, selectedDate]);

  const monthLabel = cursorMonth.toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
  });

  const selectedData = itemsByDate.get(selectedDate) || {
    events: [],
    assignments: [],
    reminders: [],
  };

  const shiftPeriod = (delta: number) => {
    if (gridMode === "week") {
      const sel = parseDateKey(selectedDate);
      sel.setDate(sel.getDate() + delta * 7);
      setSelectedDate(toDateKey(sel));
      setCursorMonth(new Date(sel.getFullYear(), sel.getMonth(), 1));
    } else {
      setCursorMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
    }
  };

  const handleGridKeyDown = (e: React.KeyboardEvent) => {
    const deltaMap: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const delta = deltaMap[e.key];
    if (!delta) return;
    e.preventDefault();
    const next = parseDateKey(selectedDate);
    next.setDate(next.getDate() + delta);
    setSelectedDate(toDateKey(next));
    setCursorMonth(new Date(next.getFullYear(), next.getMonth(), 1));
  };

  const handleSubmitEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onCreateEvent({
        title: title.trim(),
        date: selectedDate,
        time: time || null,
        category,
        location: location.trim() || null,
      });
      setTitle("");
      setLocation("");
      setShowAddForm(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Calendar Workspace"
      className="dot-matrix-surface relative flex h-full flex-col rounded-2xl p-4 sm:p-5 overflow-hidden"
    >
      {/* Header Row with Dot-Matrix CALENDAR & Double Underline */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/10">
        <div>
          <h1 className="font-dot text-2xl sm:text-3xl tracking-[0.14em] text-white leading-none">
            CALENDAR
          </h1>
          {/* Nothing Sketch Double Underline Accent */}
          <div className="mt-1.5 flex flex-col gap-[3px]">
            <div className="h-[2px] w-40 bg-white/85" />
            <div className="h-[2px] w-24 bg-[#D71921]" />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Month / Week Switcher */}
          <div className="flex rounded-full border border-white/12 bg-black/50 p-0.5 font-mono-tech text-[11px]">
            {(["month", "week"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setGridMode(mode)}
                className={`rounded-full px-2.5 py-1 uppercase transition ${
                  gridMode === mode
                    ? "bg-white text-black font-semibold"
                    : "text-[#8E8E93] hover:text-white"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-full border border-white/12 bg-black/50 px-1.5 py-1">
            <button
              type="button"
              onClick={() => shiftPeriod(-1)}
              aria-label="Previous"
              className="rounded-full p-1 text-[#8E8E93] transition hover:bg-white/10 hover:text-white"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedDate(today);
                const d = parseDateKey(today);
                setCursorMonth(new Date(d.getFullYear(), d.getMonth(), 1));
              }}
              className="px-2 font-mono-tech text-[11px] uppercase tracking-wider text-white/90 hover:text-white"
            >
              {monthLabel}
            </button>
            <button
              type="button"
              onClick={() => shiftPeriod(1)}
              aria-label="Next"
              className="rounded-full p-1 text-[#8E8E93] transition hover:bg-white/10 hover:text-white"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Calendar Grid + Selected Date Agenda */}
      <div className="mt-3 grid flex-1 min-h-0 grid-cols-1 gap-4 md:grid-cols-12">
        {/* Interactive Calendar Grid */}
        <div
          tabIndex={0}
          onKeyDown={handleGridKeyDown}
          className="md:col-span-7 flex flex-col min-h-0 outline-none"
        >
          <div className="grid grid-cols-7 gap-1 pb-1.5 text-center font-mono-tech text-[10px] tracking-widest text-[#8E8E93]">
            {WEEKDAYS.map((day) => (
              <div key={day}>{day}</div>
            ))}
          </div>

          <div
            className={`grid grid-cols-7 gap-1 flex-1 ${
              gridMode === "week" ? "items-start" : "grid-rows-6"
            }`}
          >
            {cells.map(({ date, key, inCurrentMonth }) => {
              const dayItems = itemsByDate.get(key);
              const hasAssignment = (dayItems?.assignments.length || 0) > 0;
              const hasEvent = (dayItems?.events.length || 0) > 0;
              const hasReminder = (dayItems?.reminders.length || 0) > 0;
              const isSelected = key === selectedDate;
              const isToday = key === today;

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedDate(key)}
                  className={`group relative flex flex-col items-center justify-between rounded-xl border p-1.5 transition-all ${
                    gridMode === "week" ? "h-24" : "min-h-[42px]"
                  } ${
                    isSelected
                      ? "border-white bg-white/10 shadow-[0_0_20px_rgba(255,255,255,0.08)]"
                      : isToday
                      ? "border-[#D71921]/60 bg-[#D71921]/10"
                      : "border-white/[0.06] bg-black/25 hover:border-white/25 hover:bg-white/[0.04]"
                  } ${!inCurrentMonth ? "opacity-35" : ""}`}
                >
                  <span
                    className={`font-mono-tech text-xs ${
                      isToday
                        ? "text-[#ff5d64] font-bold"
                        : isSelected
                        ? "text-white font-semibold"
                        : "text-white/85"
                    }`}
                  >
                    {date.getDate()}
                  </span>

                  {/* Crimson / White Dot Indicators */}
                  <div className="flex items-center gap-1 pt-1">
                    {hasAssignment && (
                      <span
                        title="Assignment due"
                        className="h-1.5 w-1.5 rounded-full bg-[#D71921]"
                      />
                    )}
                    {hasEvent && (
                      <span
                        title="Scheduled event"
                        className="h-1.5 w-1.5 rounded-full bg-white"
                      />
                    )}
                    {hasReminder && (
                      <span
                        title="Reminder"
                        className="h-1.5 w-1.5 rounded-full border border-white/70"
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Dot Legend */}
          <div className="mt-2 flex items-center gap-4 font-mono-tech text-[10px] text-[#8E8E93]">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#D71921]" />
              DUE
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
              EVENT
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full border border-white/70" />
              REMINDER
            </span>
          </div>
        </div>

        {/* Selected Date Agenda & Inline + Add Event */}
        <div className="md:col-span-5 flex flex-col min-h-0 rounded-xl border border-white/10 bg-black/40 p-3">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
            <div>
              <div className="font-mono-tech text-[10px] uppercase tracking-widest text-[#8E8E93]">
                {selectedDate === today ? "TODAY // AGENDA" : "SELECTED DATE"}
              </div>
              <div className="font-dot text-base text-white">
                {parseDateKey(selectedDate).toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className={`flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono-tech text-[11px] transition ${
                showAddForm
                  ? "border-white/30 bg-white/10 text-white"
                  : "border-[#D71921]/60 bg-[#D71921]/15 text-white hover:bg-[#D71921]/30"
              }`}
            >
              {showAddForm ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
              {showAddForm ? "Cancel" : "+ Add Event"}
            </button>
          </div>

          {showAddForm && (
            <form
              onSubmit={handleSubmitEvent}
              className="mt-2.5 space-y-2 rounded-xl border border-white/15 bg-[#121215] p-2.5"
            >
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Event title (e.g. CS201 Quiz)"
                className="w-full rounded-lg border border-white/10 bg-black/60 px-2.5 py-1.5 text-xs text-white placeholder-[#8E8E93] outline-none focus:border-white/40"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="rounded-lg border border-white/10 bg-black/60 px-2 py-1 font-mono-tech text-[11px] text-white outline-none focus:border-white/40"
                />
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="rounded-lg border border-white/10 bg-black/60 px-2 py-1 font-mono-tech text-[11px] text-white outline-none focus:border-white/40"
                >
                  <option value="lecture">lecture</option>
                  <option value="exam">exam</option>
                  <option value="deadline">deadline</option>
                  <option value="personal">personal</option>
                </select>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Location (optional)"
                  className="flex-1 rounded-lg border border-white/10 bg-black/60 px-2.5 py-1 text-xs text-white placeholder-[#8E8E93] outline-none focus:border-white/40"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-white px-3 py-1 font-mono-tech text-[11px] font-semibold text-black transition hover:bg-white/90 disabled:opacity-50"
                >
                  {saving ? "..." : "Save"}
                </button>
              </div>
            </form>
          )}

          {/* Day Agenda List */}
          <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto slim-scroll pr-1">
            {selectedData.assignments.map((a) => (
              <button
                key={`cw-${a.id}`}
                type="button"
                onClick={onJumpToCoursework}
                className="w-full text-left rounded-xl border border-[#D71921]/35 bg-[#D71921]/10 p-2.5 transition hover:border-[#D71921]/70"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#ff7076]">
                    CLASSROOM DUE • {a.due_time || "23:59"}
                  </span>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D71921]" />
                </div>
                <div className="mt-0.5 text-xs font-medium text-white truncate">{a.title}</div>
                <div className="font-mono-tech text-[10px] text-[#8E8E93] truncate">
                  {a.course_name}
                </div>
              </button>
            ))}

            {selectedData.events.map((ev) => (
              <div
                key={`ev-${ev.id}`}
                className="group rounded-xl border border-white/10 bg-white/[0.03] p-2.5 transition hover:border-white/25"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono-tech text-[10px] uppercase text-[#8E8E93]">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          ev.category === "exam" || ev.category === "deadline"
                            ? "bg-[#D71921]"
                            : "bg-white"
                        }`}
                      />
                      <span>{ev.category}</span>
                      {ev.time && (
                        <span className="flex items-center gap-0.5 text-white/70">
                          • <Clock className="h-2.5 w-2.5" /> {ev.time}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-white truncate">{ev.title}</div>
                    {ev.location && (
                      <div className="mt-0.5 flex items-center gap-1 font-mono-tech text-[10px] text-[#8E8E93]">
                        <MapPin className="h-2.5 w-2.5" /> {ev.location}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteEvent(ev.id)}
                    aria-label="Delete event"
                    className="opacity-0 group-hover:opacity-100 rounded p-1 text-[#8E8E93] transition hover:bg-white/10 hover:text-[#ff6b72]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}

            {selectedData.reminders.map((rem) => (
              <div
                key={`rem-${rem.id}`}
                className="rounded-xl border border-dashed border-white/15 bg-black/30 p-2.5"
              >
                <div className="flex items-center justify-between font-mono-tech text-[10px] text-[#8E8E93]">
                  <span>REMINDER {rem.time ? `• ${rem.time}` : ""}</span>
                  <span
                    className={rem.completed ? "text-emerald-400" : "text-white/70"}
                  >
                    {rem.completed ? "DONE" : rem.priority.toUpperCase()}
                  </span>
                </div>
                <div
                  className={`mt-0.5 text-xs ${
                    rem.completed ? "line-through text-[#8E8E93]" : "text-white"
                  }`}
                >
                  {rem.title}
                </div>
              </div>
            ))}

            {selectedData.events.length === 0 &&
              selectedData.assignments.length === 0 &&
              selectedData.reminders.length === 0 && (
                <div className="flex h-28 flex-col items-center justify-center rounded-xl border border-dashed border-white/10 text-center">
                  <p className="font-mono-tech text-[11px] text-[#8E8E93]">
                    NO ITEMS SCHEDULED
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(true)}
                    className="mt-1.5 font-mono-tech text-[11px] text-white underline decoration-white/30 underline-offset-4 hover:decoration-white"
                  >
                    + Add an event for {selectedDate}
                  </button>
                </div>
              )}
          </div>
        </div>
      </div>
    </section>
  );
}
