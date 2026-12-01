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
      {/* Top Stats & + New Hobby */}
      <div className="dot-matrix-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="font-mono-tech text-[10px] text-[#8E8E93]">PERSONAL SANDBOX</div>
            <div className="font-dot text-sm text-white">OFF-CAMPUS PROJECTS & STREAKS</div>
          </div>
          <div className="flex items-center gap-4 border-l border-white/10 pl-4 font-mono-tech text-xs">
            <span className="flex items-center gap-1.5 text-white">
              <Flame className="h-3.5 w-3.5 text-[#D71921]" />
              {totalStreaks} TOTAL STREAK DAYS
            </span>
            <span className="text-[#8E8E93]">{checkedToday} CHECKED IN TODAY</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="flex items-center gap-1.5 rounded-full border border-white/20 bg-white px-3.5 py-1.5 font-mono-tech text-xs font-semibold text-black transition hover:bg-white/90"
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
            className="sm:col-span-4 rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white placeholder-[#8E8E93] outline-none focus:border-white/40"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="sm:col-span-2 rounded-xl border border-white/12 bg-black/50 px-3 py-2 font-mono-tech text-xs text-white outline-none"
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
            className="sm:col-span-2 rounded-xl border border-white/12 bg-black/50 px-3 py-2 font-mono-tech text-xs text-white outline-none"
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
            className="sm:col-span-1 rounded-xl border border-white/12 bg-black/50 px-2.5 py-2 font-mono-tech text-xs text-white outline-none"
          />
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (optional)"
            className="sm:col-span-2 rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white placeholder-[#8E8E93] outline-none"
          />
          <button
            type="submit"
            className="sm:col-span-1 rounded-xl bg-[#D71921] px-3 py-2 font-mono-tech text-xs font-semibold text-white transition hover:bg-[#e8242c]"
          >
            ADD
          </button>
        </form>
      )}

      {/* Kanban Board */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 lg:grid-cols-3">
        {COLUMNS.map((col) => {
          const colItems = hobbies.filter((h) => h.status === col.key);
          return (
            <div
              key={col.key}
              className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-3.5"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <span className="font-mono-tech text-[11px] uppercase tracking-widest text-white">
                  {col.label}
                </span>
                <span className="rounded-full border border-white/15 px-2 py-0.5 font-mono-tech text-[10px] text-[#8E8E93]">
                  {colItems.length}
                </span>
              </div>

              <div className="mt-3 flex-1 space-y-3 overflow-y-auto slim-scroll pr-1">
                {colItems.map((hobby) => (
                  <div
                    key={hobby.id}
                    className="rounded-xl border border-white/12 bg-black/45 p-3.5 transition hover:border-white/25"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#8E8E93]">
                          {hobby.category} • {hobby.target_per_week}X / WK
                        </span>
                        <h3 className="mt-0.5 text-sm font-medium text-white">{hobby.name}</h3>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onCheckinHobby(hobby.id)}
                          className={`flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono-tech text-[10px] transition ${
                            hobby.completed_today
                              ? "border-emerald-400/60 bg-emerald-400/15 text-emerald-300"
                              : "border-[#D71921]/50 bg-[#D71921]/10 text-white hover:bg-[#D71921]/25"
                          }`}
                        >
                          <Flame className="h-3 w-3" />
                          {hobby.streak}D
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteHobby(hobby.id)}
                          aria-label="Delete hobby"
                          className="rounded p-1 text-[#8E8E93] hover:bg-white/10 hover:text-[#ff6b72]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Dot-matrix weekly progress indicator */}
                    <div className="mt-2.5 flex items-center gap-1">
                      {Array.from({ length: Math.min(7, hobby.target_per_week) }).map((_, idx) => (
                        <span
                          key={idx}
                          className={`h-2 w-2 rounded-full ${
                            idx < (hobby.streak % (hobby.target_per_week + 1)) ||
                            (hobby.completed_today && idx === 0)
                              ? "bg-[#D71921]"
                              : "bg-white/15"
                          }`}
                        />
                      ))}
                    </div>

                    {hobby.notes && (
                      <p className="mt-2 text-xs text-[#8E8E93]">{hobby.notes}</p>
                    )}

                    {/* Sub-tasks */}
                    <div className="mt-3 space-y-1.5 border-t border-white/10 pt-2.5">
                      {hobby.tasks.map((task) => (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => toggleSubTask(hobby, task.id)}
                          className="flex w-full items-center gap-2 text-left text-xs text-white/85 hover:text-white"
                        >
                          <span
                            className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                              task.done
                                ? "border-emerald-400 bg-emerald-400/20 text-emerald-300"
                                : "border-white/25"
                            }`}
                          >
                            {task.done && <Check className="h-2.5 w-2.5" />}
                          </span>
                          <span className={task.done ? "line-through text-[#8E8E93]" : ""}>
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
                          className="flex-1 rounded-lg border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-white placeholder-[#8E8E93] outline-none focus:border-white/30"
                        />
                        <select
                          value={hobby.status}
                          onChange={(e) => onUpdateHobby(hobby.id, { status: e.target.value })}
                          className="rounded-lg border border-white/10 bg-black/50 px-1.5 py-1 font-mono-tech text-[10px] text-[#8E8E93] outline-none"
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
                  <div className="flex h-28 items-center justify-center rounded-xl border border-dashed border-white/10 font-mono-tech text-[11px] text-[#8E8E93]">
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
