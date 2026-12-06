"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, MapPin, Plus, Repeat, Trash2, X } from "lucide-react";
import type { AssignmentItem, CalendarEvent, ReminderItem } from "@/lib/types";
import { WeekTimeGrid } from "./WeekTimeGrid";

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
const WEEKDAY_LONG = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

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
  // Follow "today" when it changes (first client render, or past midnight) unless the user
  // has picked another day. Adjusting state during render is React's recommended pattern.
  const [prevToday, setPrevToday] = useState(today);
  if (prevToday !== today) {
    setPrevToday(today);
    if (selectedDate === prevToday) {
      setSelectedDate(today);
      const d = parseDateKey(today);
      setCursorMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    }
  }
  const [showAddForm, setShowAddForm] = useState(false);

  const [title, setTitle] = useState("");
  const [time, setTime] = useState("10:00");
  const [category, setCategory] = useState<CalendarEvent["category"]>("lecture");
  const [location, setLocation] = useState("");
  const [endTime, setEndTime] = useState("");
  const [weekly, setWeekly] = useState(false);
  const [until, setUntil] = useState("");
  const [saving, setSaving] = useState(false);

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
        end_time: endTime || null,
        category,
        location: location.trim() || null,
        repeat_weekly: weekly,
        repeat_until: weekly && until ? until : null,
      });
      setTitle("");
      setLocation("");
      setEndTime("");
      setWeekly(false);
      setUntil("");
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
      {/* Controls only: no title bar across the top of the block. */}
      <div className="flex flex-wrap items-center justify-end gap-3 pb-1">

        <div className="flex items-center gap-2">
          <div className="flex rounded-full border border-cos-fg/15 bg-cos-bg/75 p-0.5 font-mono-tech text-[11px]">
            {(["month", "week"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setGridMode(mode)}
                className={`rounded-full px-2.5 py-1 uppercase transition ${
                  gridMode === mode
                    ? "bg-cos-accent text-cos-bg font-semibold"
                    : "text-cos-muted hover:text-cos-fg"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-full border border-cos-fg/15 bg-cos-bg/75 px-1.5 py-1">
            <button
              type="button"
              onClick={() => shiftPeriod(-1)}
              aria-label="Previous"
              className="rounded-full p-1 text-cos-muted transition hover:bg-cos-fg/10 hover:text-cos-fg"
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
              className="px-2 font-mono-tech text-[11px] uppercase tracking-wider text-cos-fg hover:text-cos-accent"
            >
              {monthLabel}
            </button>
            <button
              type="button"
              onClick={() => shiftPeriod(1)}
              aria-label="Next"
              className="rounded-full p-1 text-cos-muted transition hover:bg-cos-fg/10 hover:text-cos-fg"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Calendar Grid + Selected Date Agenda */}
      <div className="mt-3 grid flex-1 min-h-0 grid-cols-1 gap-4 md:grid-cols-12">
        <div
          tabIndex={0}
          onKeyDown={handleGridKeyDown}
          className={`${gridMode === "week" ? "md:col-span-8" : "md:col-span-7"} flex flex-col min-h-0 outline-none`}
        >
          {gridMode === "week" ? (
            <WeekTimeGrid
              days={cells}
              today={today}
              selectedDate={selectedDate}
              itemsByDate={itemsByDate}
              onSelectDate={setSelectedDate}
            />
          ) : (
            <>
          <div className="grid grid-cols-7 gap-1 pb-1.5 text-center font-mono-tech text-[10px] tracking-widest text-cos-muted">
            {WEEKDAYS.map((day) => (
              <div key={day}>{day}</div>
            ))}
          </div>

          <div
            className="grid grid-cols-7 grid-rows-6 gap-1 flex-1"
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
                  className={`group relative flex flex-col items-center justify-between rounded-xl border p-1.5 transition-all min-h-[42px] ${
                    isSelected
                      ? "border-cos-fg bg-cos-fg/12"
                      : isToday
                      ? "border-cos-accent/75 bg-cos-accent/12"
                      : "border-cos-fg/[0.08] bg-cos-bg/55 hover:border-cos-fg/30 hover:bg-cos-fg/[0.05]"
                  } ${!inCurrentMonth ? "opacity-35" : ""}`}
                >
                  <span
                    className={`font-mono-tech text-xs ${
                      isToday
                        ? "text-cos-accent font-bold"
                        : isSelected
                        ? "text-cos-fg font-semibold"
                        : "text-cos-fg/85"
                    }`}
                  >
                    {date.getDate()}
                  </span>

                  <div className="flex items-center gap-1 pt-1">
                    {hasAssignment && (
                      <span
                        title="Assignment due"
                        className="h-1.5 w-1.5 rounded-full bg-cos-accent"
                      />
                    )}
                    {hasEvent && (
                      <span
                        title="Scheduled event"
                        className="h-1.5 w-1.5 rounded-full bg-cos-fg"
                      />
                    )}
                    {hasReminder && (
                      <span
                        title="Reminder"
                        className="h-1.5 w-1.5 rounded-full border border-cos-fg/70"
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

            </>
          )}

          <div className="mt-2 flex items-center gap-4 font-mono-tech text-[10px] text-cos-muted">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-cos-accent" />
              DUE
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-cos-fg" />
              EVENT
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full border border-cos-fg/70" />
              REMINDER
            </span>
          </div>
        </div>

        {/* Selected Date Agenda & Inline + Add Event */}
        <div className={`${gridMode === "week" ? "md:col-span-4" : "md:col-span-5"} flex flex-col min-h-0 rounded-xl border border-cos-fg/12 bg-cos-bg/65 p-3`}>
          <div className="flex items-center justify-between gap-2 pb-1">
            <div>
              <div className="font-dot text-base text-cos-fg">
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
                  ? "border-cos-fg/35 bg-cos-fg/15 text-cos-fg"
                  : "border-cos-accent/60 bg-cos-accent/15 text-cos-accent hover:bg-cos-accent/25"
              }`}
            >
              {showAddForm ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
              {showAddForm ? "Cancel" : "+ Add Event"}
            </button>
          </div>

          {showAddForm && (
            <form
              onSubmit={handleSubmitEvent}
              className="mt-2.5 space-y-2 rounded-xl border border-cos-fg/18 bg-cos-surface p-2.5"
            >
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Event title (e.g. CS201 Quiz)"
                className="w-full rounded-lg border border-cos-fg/15 bg-cos-bg px-2.5 py-1.5 text-xs text-cos-fg placeholder-cos-muted outline-none focus:border-cos-accent"
              />
              <div className="grid grid-cols-3 gap-1.5">
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  aria-label="Start time"
                  className="rounded-lg border border-cos-fg/15 bg-cos-bg px-2 py-1 font-mono-tech text-[11px] text-cos-fg outline-none focus:border-cos-accent"
                />
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  aria-label="End time"
                  title="End time (optional)"
                  className="rounded-lg border border-cos-fg/15 bg-cos-bg px-2 py-1 font-mono-tech text-[11px] text-cos-fg outline-none focus:border-cos-accent"
                />
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="rounded-lg border border-cos-fg/15 bg-cos-bg px-2 py-1 font-mono-tech text-[11px] text-cos-fg outline-none focus:border-cos-accent"
                >
                  <option value="lecture">lecture</option>
                  <option value="exam">exam</option>
                  <option value="deadline">deadline</option>
                  <option value="personal">personal</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px] text-cos-fg">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={weekly}
                    onChange={(e) => setWeekly(e.target.checked)}
                    data-testid="event-repeat-weekly"
                    className="accent-[var(--cos-accent)]"
                  />
                  <Repeat className="h-3 w-3" />
                  REPEAT EVERY {WEEKDAY_LONG[new Date(`${selectedDate}T00:00:00`).getDay()]}
                </label>
                {weekly && (
                  <label className="flex items-center gap-1 text-cos-muted">
                    UNTIL
                    <input
                      type="date"
                      value={until}
                      min={selectedDate}
                      onChange={(e) => setUntil(e.target.value)}
                      aria-label="Repeat until (optional)"
                      className="rounded-lg border border-cos-fg/15 bg-cos-bg px-1.5 py-0.5 text-[11px] text-cos-fg outline-none focus:border-cos-accent"
                    />
                  </label>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Location (optional)"
                  className="flex-1 rounded-lg border border-cos-fg/15 bg-cos-bg px-2.5 py-1 text-xs text-cos-fg placeholder-cos-muted outline-none focus:border-cos-accent"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-cos-accent px-3 py-1 font-mono-tech text-[11px] font-semibold text-cos-bg transition hover:bg-cos-accent-hi disabled:opacity-50"
                >
                  {saving ? "..." : "Save"}
                </button>
              </div>
            </form>
          )}

          <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto slim-scroll pr-1">
            {selectedData.assignments.map((a) => (
              <button
                key={`cw-${a.id}`}
                type="button"
                onClick={onJumpToCoursework}
                className="w-full text-left rounded-xl border border-cos-accent/40 bg-cos-accent/10 p-2.5 transition hover:border-cos-accent"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10px] uppercase tracking-wider text-cos-accent">
                    CLASSROOM DUE • {a.due_time || "23:59"}
                  </span>
                  <span className="h-1.5 w-1.5 rounded-full bg-cos-accent" />
                </div>
                <div className="mt-0.5 text-xs font-medium text-cos-fg truncate">{a.title}</div>
                <div className="font-mono-tech text-[10px] text-cos-muted truncate">
                  {a.course_name}
                </div>
              </button>
            ))}

            {selectedData.events.map((ev) => (
              <div
                key={`ev-${ev.id}`}
                className="group rounded-xl border border-cos-fg/12 bg-cos-fg/[0.04] p-2.5 transition hover:border-cos-fg/30"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono-tech text-[10px] uppercase text-cos-muted">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          ev.category === "exam" || ev.category === "deadline"
                            ? "bg-cos-accent"
                            : "bg-cos-fg"
                        }`}
                      />
                      <span>{ev.category}</span>
                      {ev.time && (
                        <span className="flex items-center gap-0.5 text-cos-fg/75">
                          • <Clock className="h-2.5 w-2.5" /> {ev.time}
                          {ev.end_time ? `–${ev.end_time}` : ""}
                        </span>
                      )}
                      {ev.repeat_weekly && (
                        <span className="flex items-center gap-0.5 text-cos-accent" title="Repeats every week">
                          • <Repeat className="h-2.5 w-2.5" /> WEEKLY
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-cos-fg truncate">
                      {ev.title}
                    </div>
                    {ev.location && (
                      <div className="mt-0.5 flex items-center gap-1 font-mono-tech text-[10px] text-cos-muted">
                        <MapPin className="h-2.5 w-2.5" /> {ev.location}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteEvent(ev.id)}
                    aria-label={ev.repeat_weekly ? "Delete this weekly event (every week)" : "Delete event"}
                    title={ev.repeat_weekly ? "Deletes it from every week" : undefined}
                    className="opacity-0 group-hover:opacity-100 rounded p-1 text-cos-muted transition hover:bg-cos-fg/10 hover:text-cos-accent"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}

            {selectedData.reminders.map((rem) => (
              <div
                key={`rem-${rem.id}`}
                className="rounded-xl border border-dashed border-cos-fg/18 bg-cos-bg/50 p-2.5"
              >
                <div className="flex items-center justify-between font-mono-tech text-[10px] text-cos-muted">
                  <span>REMINDER {rem.time ? `• ${rem.time}` : ""}</span>
                  <span className={rem.completed ? "text-emerald-400" : "text-cos-accent"}>
                    {rem.completed ? "DONE" : rem.priority.toUpperCase()}
                  </span>
                </div>
                <div
                  className={`mt-0.5 text-xs ${
                    rem.completed ? "line-through text-cos-muted" : "text-cos-fg"
                  }`}
                >
                  {rem.title}
                </div>
              </div>
            ))}

            {selectedData.events.length === 0 &&
              selectedData.assignments.length === 0 &&
              selectedData.reminders.length === 0 && (
                <div className="flex h-28 flex-col items-center justify-center rounded-xl border border-dashed border-cos-fg/12 text-center">
                  <p className="font-mono-tech text-[11px] text-cos-muted">
                    NO ITEMS SCHEDULED
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(true)}
                    className="mt-1.5 font-mono-tech text-[11px] text-cos-accent underline decoration-cos-accent/40 underline-offset-4 hover:decoration-cos-accent"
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
