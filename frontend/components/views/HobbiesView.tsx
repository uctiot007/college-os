"use client";

import React, { useState } from "react";
import { Check, Flame, Plus, Trash2 } from "lucide-react";
import type { HobbyItem, HobbyTask } from "@/lib/types";

interface HobbiesViewProps {
  hobbies: HobbyItem[];
  onCreateHobby: (payload: {
    name: string;
    category: string;
    target_per_week: number;
    status: string;
    notes?: string;
    tasks?: HobbyTask[];
  }) => Promise<void>;
  onCheckinHobby: (id: number) => Promise<void>;
  onUpdateHobby: (id: number, payload: Partial<Omit<HobbyItem, "id" | "created_at">>) => Promise<void>;
  onDeleteHobby: (id: number) => Promise<void>;
}

const COLUMNS: Array<{ key: "active" | "backlog" | "completed"; label: string }> = [
  { key: "active", label: "ACTIVE HABITS" },
  { key: "backlog", label: "PROJECT BACKLOG" },
  { key: "completed", label: "COMPLETED" },
];

export function HobbiesView({
  hobbies,
  onCreateHobby,
  onCheckinHobby,
  onUpdateHobby,
  onDeleteHobby,
}: HobbiesViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Creative");
  const [target, setTarget] = useState(3);
  const [status, setStatus] = useState<"active" | "backlog">("active");
  const [notes, setNotes] = useState("");
  const [newTaskText, setNewTaskText] = useState<Record<number, string>>({});

  const totalStreaks = hobbies.reduce((acc, h) => acc + h.streak, 0);
  const checkedToday = hobbies.filter((h) => h.completed_today).length;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreateHobby({
      name: name.trim(),
      category,
      target_per_week: target,
      status,
      notes: notes.trim() || undefined,
      tasks: [],
    });
    setName("");
    setNotes("");
    setShowForm(false);
  };

  const toggleSubTask = async (hobby: HobbyItem, taskId: string) => {
    const updated = hobby.tasks.map((t) =>
      t.id === taskId ? { ...t, done: !t.done } : t
    );
    await onUpdateHobby(hobby.id, { tasks: updated });
  };

  const addSubTask = async (hobby: HobbyItem) => {
    const text = (newTaskText[hobby.id] || "").trim();
    if (!text) return;
    const updated = [
      ...hobby.tasks,
      { id: `${Date.now()}`, title: text, done: false },
    ];
    await onUpdateHobby(hobby.id, { tasks: updated });
    setNewTaskText((prev) => ({ ...prev, [hobby.id]: "" }));
  };

  return (
    <div className="flex flex-1 flex-col min-h-0 gap-4">
      <div className="dot-matrix-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="font-mono-tech text-[10px] text-cos-muted">PERSONAL SANDBOX</div>
            <div className="font-dot text-sm text-cos-fg">OFF-CAMPUS PROJECTS & STREAKS</div>
          </div>
          <div className="flex items-center gap-4 border-l border-cos-fg/15 pl-4 font-mono-tech text-xs">
            <span className="flex items-center gap-1.5 text-cos-fg">
              <Flame className="h-3.5 w-3.5 text-cos-accent" />
              {totalStreaks} TOTAL STREAK DAYS
            </span>
            <span className="text-cos-muted">{checkedToday} CHECKED IN TODAY</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="flex items-center gap-1.5 rounded-full bg-cos-accent px-3.5 py-1.5 font-mono-tech text-xs font-semibold text-cos-bg transition hover:bg-cos-accent-hi"
        >
          <Plus className="h-3.5 w-3.5" />
          {showForm ? "CLOSE" : "NEW HOBBY"}
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="dot-matrix-surface grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-12"
        >
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Hobby or side-project name..."
            className="sm:col-span-4 rounded-xl border border-cos-fg/15 bg-cos-bg px-3 py-2 text-xs text-cos-fg placeholder-cos-muted outline-none focus:border-cos-accent"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="sm:col-span-2 rounded-xl border border-cos-fg/15 bg-cos-bg px-3 py-2 font-mono-tech text-xs text-cos-fg outline-none"
          >
            <option value="Creative">Creative</option>
            <option value="Music">Music</option>
            <option value="Design">Design</option>
            <option value="Fitness">Fitness</option>
            <option value="Build">Build</option>
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as "active" | "backlog")}
            className="sm:col-span-2 rounded-xl border border-cos-fg/15 bg-cos-bg px-3 py-2 font-mono-tech text-xs text-cos-fg outline-none"
          >
            <option value="active">Active</option>
            <option value="backlog">Backlog</option>
          </select>
          <input
            type="number"
            min={1}
            max={7}
            value={target}
            onChange={(e) => setTarget(Number(e.target.value))}
            title="Target sessions per week"
            className="sm:col-span-1 rounded-xl border border-cos-fg/15 bg-cos-bg px-2.5 py-2 font-mono-tech text-xs text-cos-fg outline-none"
          />
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (optional)"
            className="sm:col-span-2 rounded-xl border border-cos-fg/15 bg-cos-bg px-3 py-2 text-xs text-cos-fg placeholder-cos-muted outline-none"
          />
          <button
            type="submit"
            className="sm:col-span-1 rounded-xl bg-cos-accent px-3 py-2 font-mono-tech text-xs font-semibold text-cos-bg transition hover:bg-cos-accent-hi"
          >
            ADD
          </button>
        </form>
      )}

      <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 lg:grid-cols-3">
        {COLUMNS.map((col) => {
          const colItems = hobbies.filter((h) => h.status === col.key);
          return (
            <div
              key={col.key}
              className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-3.5"
            >
              <div className="flex items-center justify-between border-b border-cos-fg/12 pb-2.5">
                <span className="font-mono-tech text-[11px] uppercase tracking-widest text-cos-fg">
                  {col.label}
                </span>
                <span className="rounded-full border border-cos-fg/18 px-2 py-0.5 font-mono-tech text-[10px] text-cos-muted">
                  {colItems.length}
                </span>
              </div>

              <div className="mt-3 flex-1 space-y-3 overflow-y-auto slim-scroll pr-1">
                {colItems.map((hobby) => (
                  <div
                    key={hobby.id}
                    className="rounded-xl border border-cos-fg/14 bg-cos-bg/65 p-3.5 transition hover:border-cos-fg/30"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono-tech text-[10px] uppercase tracking-wider text-cos-muted">
                          {hobby.category} • {hobby.target_per_week}X / WK
                        </span>
                        <h3 className="mt-0.5 text-sm font-medium text-cos-fg">{hobby.name}</h3>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onCheckinHobby(hobby.id)}
                          className={`flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono-tech text-[10px] transition ${
                            hobby.completed_today
                              ? "border-emerald-400/60 bg-emerald-400/15 text-emerald-300"
                              : "border-cos-accent/55 bg-cos-accent/12 text-cos-accent hover:bg-cos-accent/25"
                          }`}
                        >
                          <Flame className="h-3 w-3" />
                          {hobby.streak}D
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteHobby(hobby.id)}
                          aria-label="Delete hobby"
                          className="rounded p-1 text-cos-muted hover:bg-cos-fg/10 hover:text-cos-accent"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-col gap-1.5">
                      {/* This week's progress toward the weekly target */}
                      <div className="flex items-center gap-1" title={`${hobby.done_this_week ?? 0} of ${hobby.target_per_week} this week`}>
                        {Array.from({ length: Math.min(7, hobby.target_per_week) }).map((_, idx) => (
                          <span
                            key={idx}
                            className={`h-2 w-2 rounded-full ${
                              idx < (hobby.done_this_week ?? 0) ? "bg-cos-accent" : "bg-cos-fg/15"
                            }`}
                          />
                        ))}
                        <span className="ml-1.5 font-mono-tech text-[9px] text-cos-muted">
                          {hobby.done_this_week ?? 0}/{hobby.target_per_week} THIS WEEK
                        </span>
                      </div>
                      {/* Last 14 days as a glyph strip */}
                      <div className="flex items-center gap-[3px]" aria-label="Last 14 days">
                        {Array.from({ length: 14 }).map((_, idx) => {
                          const d = new Date();
                          d.setDate(d.getDate() - (13 - idx));
                          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                          const on = (hobby.recent_days ?? []).includes(key);
                          return <span key={key} className="glyph-dot" data-on={on} data-hot={on && idx === 13} title={key} />;
                        })}
                      </div>
                    </div>

                    {hobby.notes && (
                      <p className="mt-2 text-xs text-cos-muted">{hobby.notes}</p>
                    )}

                    <div className="mt-3 space-y-1.5 border-t border-cos-fg/12 pt-2.5">
                      {hobby.tasks.map((task) => (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => toggleSubTask(hobby, task.id)}
                          className="flex w-full items-center gap-2 text-left text-xs text-cos-fg/90 hover:text-cos-fg"
                        >
                          <span
                            className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                              task.done
                                ? "border-emerald-400 bg-emerald-400/20 text-emerald-300"
                                : "border-cos-fg/30"
                            }`}
                          >
                            {task.done && <Check className="h-2.5 w-2.5" />}
                          </span>
                          <span className={task.done ? "line-through text-cos-muted" : ""}>
                            {task.title}
                          </span>
                        </button>
                      ))}

                      <div className="flex gap-1.5 pt-1">
                        <input
                          type="text"
                          value={newTaskText[hobby.id] || ""}
                          onChange={(e) =>
                            setNewTaskText((prev) => ({ ...prev, [hobby.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void addSubTask(hobby);
                            }
                          }}
                          placeholder="+ Add step..."
                          className="flex-1 rounded-lg border border-cos-fg/12 bg-cos-bg/75 px-2 py-1 text-[11px] text-cos-fg placeholder-cos-muted outline-none focus:border-cos-accent"
                        />
                        <select
                          value={hobby.status}
                          onChange={(e) => onUpdateHobby(hobby.id, { status: e.target.value })}
                          className="rounded-lg border border-cos-fg/12 bg-cos-bg/75 px-1.5 py-1 font-mono-tech text-[10px] text-cos-muted outline-none"
                        >
                          <option value="active">active</option>
                          <option value="backlog">backlog</option>
                          <option value="completed">done</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ))}

                {colItems.length === 0 && (
                  <div className="flex h-28 items-center justify-center rounded-xl border border-dashed border-cos-fg/14 font-mono-tech text-[11px] text-cos-muted">
                    EMPTY COLUMN
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
