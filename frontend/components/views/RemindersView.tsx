"use client";

import React, { useState } from "react";
import {
  BellPlus,
  CalendarPlus,
  Check,
  ExternalLink,
  Link2,
  Plus,
  RefreshCw,
  Repeat,
  Trash2,
} from "lucide-react";
import type { CollegeEmail, ReminderItem } from "@/lib/types";

const WEEKDAY_LONG = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

interface RemindersViewProps {
  today: string;
  connected: boolean;
  reminders: ReminderItem[];
  emails: CollegeEmail[];
  emailError: string | null;
  emailEnableUrl: string | null;
  isSyncing: boolean;
  onCreateReminder: (payload: Omit<ReminderItem, "id" | "created_at">) => Promise<void>;
  onToggleReminder: (id: number, completed: boolean) => Promise<void>;
  onDeleteReminder: (id: number) => Promise<void>;
  onConvertReminderToEvent: (id: number) => Promise<void>;
  onCreateEventFromEmail: (email: CollegeEmail) => Promise<void>;
  onConnect: () => void;
  onRetrySync: () => Promise<void>;
}

export function RemindersView({
  today,
  connected,
  reminders,
  emails,
  emailError,
  emailEnableUrl,
  isSyncing,
  onCreateReminder,
  onToggleReminder,
  onDeleteReminder,
  onConvertReminderToEvent,
  onCreateEventFromEmail,
  onConnect,
  onRetrySync,
}: RemindersViewProps) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("18:00");
  const [priority, setPriority] = useState<"normal" | "urgent">("normal");
  const [weekly, setWeekly] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await onCreateReminder({
      title: title.trim(),
      date,
      time: time || null,
      priority,
      completed: false,
      source: "manual",
      source_ref: null,
      notes: null,
      repeat_weekly: weekly,
    });
    setTitle("");
    setWeekly(false);
    flashToast(weekly ? "Weekly reminder added" : "Reminder added");
  };

  return (
    <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Unified Reminders */}
      <section className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-4 lg:col-span-6">
        {toast && (
          <span className="mb-2 self-end rounded-full border border-emerald-400/40 bg-emerald-400/15 px-2.5 py-0.5 font-mono-tech text-[10px] text-emerald-300">
            {toast}
          </span>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New reminder..."
            className="sm:col-span-5 rounded-xl border border-cos-fg/15 bg-cos-bg/80 px-3 py-2 text-xs text-cos-fg placeholder-cos-muted outline-none focus:border-cos-accent"
          />
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="sm:col-span-3 rounded-xl border border-cos-fg/15 bg-cos-bg/80 px-2.5 py-2 font-mono-tech text-[11px] text-cos-fg outline-none"
          />
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="sm:col-span-2 rounded-xl border border-cos-fg/15 bg-cos-bg/80 px-2 py-2 font-mono-tech text-[11px] text-cos-fg outline-none"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as "normal" | "urgent")}
            className="sm:col-span-2 rounded-xl border border-cos-fg/15 bg-cos-bg/80 px-2 py-2 font-mono-tech text-[11px] text-cos-fg outline-none"
          >
            <option value="normal">normal</option>
            <option value="urgent">urgent</option>
          </select>
          <label className="sm:col-span-12 flex cursor-pointer items-center gap-1.5 font-mono-tech text-[11px] text-cos-fg">
            <input
              type="checkbox"
              checked={weekly}
              onChange={(e) => setWeekly(e.target.checked)}
              data-testid="reminder-repeat-weekly"
              className="accent-[var(--cos-accent)]"
            />
            <Repeat className="h-3 w-3" />
            REPEAT EVERY {WEEKDAY_LONG[new Date(`${date}T00:00:00`).getDay()]}
            {time ? ` AT ${time}` : ""}
          </label>
          <button
            type="submit"
            className="sm:col-span-12 flex items-center justify-center gap-1.5 rounded-xl bg-cos-accent py-2 font-mono-tech text-xs font-semibold text-cos-bg transition hover:bg-cos-accent-hi"
          >
            <Plus className="h-3.5 w-3.5" />
            ADD REMINDER
          </button>
        </form>

        <div className="mt-3 flex-1 space-y-2 overflow-y-auto slim-scroll pr-1">
          {reminders.map((rem) => (
            <div
              key={rem.id}
              className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                rem.completed
                  ? "border-cos-fg/8 bg-cos-bg/40 opacity-60"
                  : rem.priority === "urgent"
                  ? "border-cos-accent/45 bg-cos-accent/10"
                  : "border-cos-fg/14 bg-cos-bg/65"
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onToggleReminder(rem.id, !rem.completed)}
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                    rem.completed
                      ? "border-emerald-400 bg-emerald-400/20 text-emerald-300"
                      : "border-cos-fg/35 hover:border-cos-accent"
                  }`}
                >
                  {rem.completed && <Check className="h-3 w-3" />}
                </button>
                <div className="min-w-0">
                  <div
                    className={`text-xs font-medium ${
                      rem.completed ? "line-through text-cos-muted" : "text-cos-fg"
                    }`}
                  >
                    {rem.title}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono-tech text-[10px] text-cos-muted">
                    <span>{rem.date === today ? "TODAY" : rem.date}</span>
                    {rem.time && <span>• {rem.time}</span>}
                    {rem.repeat_weekly && (
                      <span className="flex items-center gap-0.5 text-cos-accent" title="Comes back every week">
                        • <Repeat className="h-2.5 w-2.5" /> WEEKLY
                      </span>
                    )}
                    <span className={rem.priority === "urgent" ? "text-cos-accent" : "text-cos-muted"}>
                      • {rem.priority.toUpperCase()}
                    </span>
                    <span>• {rem.source.toUpperCase()}</span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  title="Convert to Calendar Event"
                  onClick={async () => {
                    await onConvertReminderToEvent(rem.id);
                    flashToast("Added to Calendar");
                  }}
                  className="rounded-lg border border-cos-fg/14 p-1.5 text-cos-muted transition hover:border-cos-accent/50 hover:text-cos-fg"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Delete reminder"
                  onClick={() => onDeleteReminder(rem.id)}
                  className="rounded-lg border border-cos-fg/14 p-1.5 text-cos-muted transition hover:border-cos-accent/50 hover:text-cos-accent"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Right: Filtered College Gmail Feed */}
      <section className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-4 lg:col-span-6">

        {!connected ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center p-6">
            <Link2 className="h-8 w-8 text-cos-accent" />
            <p className="mt-3 text-sm font-medium text-cos-fg">Gmail feed is disconnected</p>
            <p className="mt-1 max-w-sm text-xs text-cos-muted">
              Connect your Google account to automatically filter exam notices, lecture updates,
              and assignment emails here.
            </p>
            <button
              type="button"
              onClick={onConnect}
              className="mt-4 rounded-full bg-cos-accent px-4 py-2 font-mono-tech text-xs font-semibold text-cos-bg"
            >
              CONNECT GOOGLE
            </button>
          </div>
        ) : (
          <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto slim-scroll pr-1">
            {emailError && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cos-accent/45 bg-cos-accent/12 px-3.5 py-3">
                <p className="font-mono-tech text-xs text-cos-accent-hi flex-1 min-w-[200px]">
                  {emailError}
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  {emailEnableUrl && (
                    <a
                      href={emailEnableUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-cos-accent px-3.5 py-1.5 font-mono-tech text-[11px] font-semibold text-cos-bg"
                    >
                      ENABLE API <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => void onRetrySync()}
                    className="inline-flex items-center gap-1 rounded-full border border-cos-fg/25 px-3 py-1.5 font-mono-tech text-[11px] text-cos-fg hover:border-cos-accent disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin" : ""}`} />
                    RETRY SYNC
                  </button>
                </div>
              </div>
            )}

            {emails.map((email) => (
              <div
                key={email.id}
                className="rounded-xl border border-cos-fg/14 bg-cos-bg/65 p-3.5 transition hover:border-cos-fg/30"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-mono-tech text-[10px] text-cos-muted">
                      {email.unread && (
                        <span className="h-1.5 w-1.5 rounded-full bg-cos-accent" />
                      )}
                      <span className="truncate">{email.from}</span>
                    </div>
                    <h3 className="mt-1 text-xs font-semibold text-cos-fg">{email.subject}</h3>
                  </div>
                  <span className="shrink-0 font-mono-tech text-[10px] text-cos-muted">
                    {email.iso_date
                      ? new Date(email.iso_date).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                        })
                      : ""}
                  </span>
                </div>

                <p className="mt-1.5 line-clamp-2 text-xs text-cos-muted">{email.snippet}</p>

                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onCreateReminder({
                        title: email.subject,
                        date: today,
                        time: null,
                        priority: "urgent",
                        completed: false,
                        source: "gmail",
                        source_ref: email.id,
                        notes: email.snippet,
                      });
                      flashToast("Saved to Reminders");
                    }}
                    className="flex items-center gap-1 rounded-full border border-cos-fg/18 bg-cos-fg/8 px-2.5 py-1 font-mono-tech text-[10px] text-cos-fg transition hover:border-cos-accent hover:text-cos-accent"
                  >
                    <BellPlus className="h-3 w-3" />
                    + REMINDER
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onCreateEventFromEmail(email);
                      flashToast("Added to Calendar");
                    }}
                    className="flex items-center gap-1 rounded-full border border-cos-fg/18 bg-cos-fg/8 px-2.5 py-1 font-mono-tech text-[10px] text-cos-fg transition hover:border-cos-accent hover:text-cos-accent"
                  >
                    <CalendarPlus className="h-3 w-3" />
                    + CALENDAR
                  </button>
                </div>
              </div>
            ))}

            {emails.length === 0 && !emailError && (
              <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-cos-fg/14 font-mono-tech text-xs text-cos-muted">
                NO MATCHING COLLEGE EMAILS FOUND
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
