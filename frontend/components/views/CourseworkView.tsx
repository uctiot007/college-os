"use client";

import React, { useMemo, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  Link2,
  RefreshCw,
  Save,
  StickyNote,
} from "lucide-react";
import type { AssignmentItem, CourseItem, CourseNote } from "@/lib/types";
import { ClassroomLauncher } from "../ClassroomLauncher";

interface CourseworkViewProps {
  connected: boolean;
  courses: CourseItem[];
  assignments: AssignmentItem[];
  courseNotes: CourseNote[];
  error: string | null;
  enableUrl: string | null;
  isSyncing: boolean;
  onSaveNote: (courseId: string, courseName: string, content: string) => Promise<void>;
  onConnect: () => void;
  onRetrySync: () => Promise<void>;
}

type Pane = "deadlines" | "classroom";

/** Deadlines (synced through the Classroom API) and the full Classroom site, side by side as tabs. */
export function CourseworkView(props: CourseworkViewProps) {
  const [pane, setPane] = useState<Pane>("deadlines");
  const [openUrl, setOpenUrl] = useState<string | null>(null);
  const tabs: Array<{ id: Pane; label: string }> = [
    { id: "deadlines", label: "Deadlines" },
    { id: "classroom", label: "Full Classroom" },
  ];
  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3">
      <div role="tablist" aria-label="Coursework" className="flex w-fit gap-1 rounded-full border border-cos-fg/15 bg-cos-surface/80 p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={pane === t.id}
            onClick={() => setPane(t.id)}
            className={`rounded-full px-4 py-1.5 font-mono-tech text-[10px] uppercase tracking-wider transition ${
              pane === t.id ? "bg-cos-accent text-cos-bg" : "text-cos-muted hover:text-cos-fg"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {pane === "deadlines" ? (
        <DeadlinesPane
          {...props}
          onOpenInClassroom={(url) => {
            setOpenUrl(url);
            setPane("classroom");
          }}
        />
      ) : (
        <ClassroomLauncher openUrl={openUrl} onOpened={() => setOpenUrl(null)} />
      )}
    </div>
  );
}

function DeadlinesPane({
  connected,
  courses,
  assignments,
  courseNotes,
  error,
  enableUrl,
  isSyncing,
  onSaveNote,
  onConnect,
  onRetrySync,
  onOpenInClassroom,
}: CourseworkViewProps & { onOpenInClassroom: (url: string) => void }) {
  const [selectedCourseId, setSelectedCourseId] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "submitted">("all");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingNote, setSavingNote] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const activeCourse = useMemo(() => {
    if (selectedCourseId !== "ALL") {
      return courses.find((c) => c.id === selectedCourseId) || null;
    }
    return courses[0] || null;
  }, [courses, selectedCourseId]);

  const noteDraft = useMemo(() => {
    if (!activeCourse) return "";
    if (activeCourse.id in noteDrafts) return noteDrafts[activeCourse.id];
    const existing = courseNotes.find((n) => n.course_id === activeCourse.id);
    return existing?.content || "";
  }, [activeCourse, courseNotes, noteDrafts]);

  const filteredAssignments = useMemo(() => {
    return assignments.filter((a) => {
      if (selectedCourseId !== "ALL" && a.course_id !== selectedCourseId) return false;
      if (statusFilter === "pending" && a.is_submitted) return false;
      if (statusFilter === "submitted" && !a.is_submitted) return false;
      return true;
    });
  }, [assignments, selectedCourseId, statusFilter]);

  const handleSaveNote = async () => {
    if (!activeCourse) return;
    setSavingNote(true);
    try {
      await onSaveNote(activeCourse.id, activeCourse.name, noteDraft);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
    } finally {
      setSavingNote(false);
    }
  };

  if (!connected) {
    return (
      <div className="dot-matrix-surface flex flex-1 flex-col items-center justify-center rounded-2xl p-8 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full border border-cos-accent/45 bg-cos-accent/12">
          <Link2 className="h-6 w-6 text-cos-accent" />
        </div>
        <h2 className="mt-4 font-dot text-2xl tracking-wider text-cos-fg">
          GOOGLE CLASSROOM DISCONNECTED
        </h2>
        <p className="mt-2 max-w-md text-sm text-cos-muted">
          Authorize your Google account once to pull active courses, upcoming coursework deadlines,
          submission states, and sync assignments straight into your calendar.
        </p>
        <button
          type="button"
          onClick={onConnect}
          className="mt-5 rounded-full bg-cos-accent px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-cos-bg transition hover:bg-cos-accent-hi"
        >
          Connect Google Account
        </button>
      </div>
    );
  }

  return (
    <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Courses List */}
      <aside className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-4 lg:col-span-3">
        <div className="flex items-center justify-between border-b border-cos-fg/12 pb-2.5">
          <span className="font-mono-tech text-[11px] uppercase tracking-widest text-cos-muted">
            ACTIVE COURSES ({courses.length})
          </span>
          <BookOpen className="h-3.5 w-3.5 text-cos-muted" />
        </div>

        <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto slim-scroll pr-1">
          <button
            type="button"
            onClick={() => setSelectedCourseId("ALL")}
            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
              selectedCourseId === "ALL"
                ? "border-cos-accent bg-cos-accent/12 text-cos-fg"
                : "border-cos-fg/12 bg-cos-bg/50 text-cos-fg/80 hover:border-cos-fg/30"
            }`}
          >
            <span className="text-xs font-medium">All Courses</span>
            <span className="font-mono-tech text-[10px] text-cos-muted">
              {assignments.length}
            </span>
          </button>

          {courses.map((course) => {
            const count = assignments.filter(
              (a) => a.course_id === course.id && !a.is_submitted
            ).length;
            const active = selectedCourseId === course.id;
            return (
              <button
                key={course.id}
                type="button"
                onClick={() => setSelectedCourseId(course.id)}
                className={`flex w-full items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                  active
                    ? "border-cos-accent bg-cos-accent/12 text-cos-fg"
                    : "border-cos-fg/12 bg-cos-bg/50 text-cos-fg/85 hover:border-cos-fg/30"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium">{course.name}</div>
                  {course.section && (
                    <div className="truncate font-mono-tech text-[10px] text-cos-muted">
                      {course.section}
                    </div>
                  )}
                </div>
                {count > 0 && (
                  <span className="shrink-0 rounded-full bg-cos-accent/20 border border-cos-accent/55 px-1.5 py-0.5 font-mono-tech text-[10px] text-cos-accent">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Assignments Stream */}
      <div className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-4 lg:col-span-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cos-fg/12 pb-3">
          <div>
            <div className="font-mono-tech text-[10px] uppercase tracking-widest text-cos-muted">
              DEADLINE QUEUE // SORTED BY EARLIEST
            </div>
            <h2 className="font-dot text-lg text-cos-fg">
              {selectedCourseId === "ALL"
                ? "ALL ASSIGNMENTS"
                : activeCourse?.name || "COURSEWORK"}
            </h2>
          </div>

          <div className="flex rounded-full border border-cos-fg/15 bg-cos-bg/75 p-0.5 font-mono-tech text-[11px]">
            {(["all", "pending", "submitted"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`rounded-full px-2.5 py-1 uppercase transition ${
                  statusFilter === f
                    ? "bg-cos-accent text-cos-bg font-semibold"
                    : "text-cos-muted hover:text-cos-fg"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cos-accent/45 bg-cos-accent/12 px-3.5 py-3">
            <p className="font-mono-tech text-xs text-cos-accent-hi flex-1 min-w-[200px]">
              {error}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              {enableUrl && (
                <a
                  href={enableUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-cos-accent px-3.5 py-1.5 font-mono-tech text-[11px] font-semibold text-cos-bg transition hover:bg-cos-accent-hi"
                >
                  ENABLE API <ExternalLink className="h-3 w-3" />
                </a>
              )}
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => void onRetrySync()}
                className="inline-flex items-center gap-1 rounded-full border border-cos-fg/25 px-3 py-1.5 font-mono-tech text-[11px] text-cos-fg transition hover:border-cos-accent disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin" : ""}`} />
                RETRY SYNC
              </button>
            </div>
          </div>
        )}

        <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto slim-scroll pr-1">
          {filteredAssignments.map((a) => (
            <div
              key={a.id}
              className={`rounded-xl border p-3.5 transition ${
                !a.is_submitted && a.is_upcoming
                  ? "border-cos-accent/40 bg-cos-accent/[0.07]"
                  : "border-cos-fg/12 bg-cos-bg/55"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[10px]">
                    <span className="rounded bg-cos-fg/12 px-1.5 py-0.5 text-cos-fg">
                      {a.course_name}
                    </span>
                    <span
                      className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${
                        a.is_submitted
                          ? "bg-emerald-500/15 text-emerald-300"
                          : a.is_upcoming
                          ? "bg-cos-accent/20 text-cos-accent"
                          : "bg-cos-fg/10 text-cos-muted"
                      }`}
                    >
                      {a.is_submitted ? (
                        <CheckCircle2 className="h-2.5 w-2.5" />
                      ) : (
                        <Clock className="h-2.5 w-2.5" />
                      )}
                      {a.submission_state}
                    </span>
                    {a.max_points !== null && (
                      <span className="text-cos-muted">{a.max_points} PTS</span>
                    )}
                  </div>
                  <h3 className="mt-1.5 text-sm font-medium text-cos-fg">{a.title}</h3>
                  {a.description && (
                    <p className="mt-1 line-clamp-2 text-xs text-cos-muted">{a.description}</p>
                  )}
                </div>

                <div className="shrink-0 text-right">
                  <div className="font-mono-tech text-xs text-cos-fg">
                    {a.due_date || "No due date"}
                  </div>
                  {a.due_time && (
                    <div className="font-mono-tech text-[10px] text-cos-muted">
                      {a.due_time}
                    </div>
                  )}
                  {a.alternate_link && (
                    <button
                      type="button"
                      onClick={() => onOpenInClassroom(a.alternate_link)}
                      className="mt-2 inline-flex items-center gap-1 font-mono-tech text-[10px] text-cos-accent hover:underline"
                    >
                      OPEN IN CLASSROOM <ExternalLink className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}

          {filteredAssignments.length === 0 && (
            <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-cos-fg/14 text-center">
              <p className="font-mono-tech text-xs text-cos-muted">
                NO ASSIGNMENTS MATCH THIS FILTER
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Quick Subject Notes */}
      <aside className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-4 lg:col-span-3">
        <div className="flex items-center justify-between border-b border-cos-fg/12 pb-2.5">
          <div className="flex items-center gap-1.5">
            <StickyNote className="h-3.5 w-3.5 text-cos-accent" />
            <span className="font-mono-tech text-[11px] uppercase tracking-widest text-cos-fg">
              SUBJECT NOTES
            </span>
          </div>
          {savedNotice && (
            <span className="font-mono-tech text-[10px] text-emerald-400">SAVED</span>
          )}
        </div>

        {activeCourse ? (
          <div className="mt-3 flex flex-1 flex-col min-h-0">
            <div className="truncate font-mono-tech text-[11px] text-cos-muted">
              {activeCourse.name}
            </div>
            <textarea
              value={noteDraft}
              onChange={(e) =>
                setNoteDrafts((prev) => ({
                  ...prev,
                  [activeCourse.id]: e.target.value,
                }))
              }
              placeholder="Write exam tips, syllabus links, office hours, or lab commands for this subject..."
              className="mt-2 flex-1 resize-none rounded-xl border border-cos-fg/15 bg-cos-bg/75 p-3 text-xs leading-relaxed text-cos-fg placeholder-cos-muted outline-none focus:border-cos-accent"
            />
            <button
              type="button"
              disabled={savingNote}
              onClick={handleSaveNote}
              className="mt-3 flex items-center justify-center gap-1.5 rounded-xl bg-cos-accent px-3 py-2 font-mono-tech text-xs font-semibold text-cos-bg transition hover:bg-cos-accent-hi disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingNote ? "SAVING..." : "SAVE SUBJECT NOTE"}
            </button>
          </div>
        ) : (
          <div className="mt-6 text-center font-mono-tech text-xs text-cos-muted">
            No courses found yet.
          </div>
        )}
      </aside>
    </div>
  );
}
