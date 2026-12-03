"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BookOpen,
  Command,
  Compass,
  Disc3,
  RefreshCw,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  AuthStatus,
  CalendarEvent,
  CollegeEmail,
  DashboardData,
  HobbyItem,
  HobbyTask,
  ReminderItem,
  ViewMode,
} from "@/lib/types";
import { CalendarWidget } from "./CalendarWidget";
import { CommandPalette } from "./CommandPalette";
import { ConnectionRing } from "./ConnectionRing";
import { MusicProvider, useMusic } from "./MusicContext";
import { TickerCarousel } from "./TickerCarousel";
import { CourseworkView } from "./views/CourseworkView";
import { HobbiesView } from "./views/HobbiesView";
import { MusicView } from "./views/MusicView";
import { RemindersView } from "./views/RemindersView";

const DEFAULT_AUTH: AuthStatus = {
  connected: false,
  email: null,
  scopes: [],
  credentials_configured: true,
  auth_in_progress: false,
  last_error: null,
};

function getLocalToday(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function CollegeOSShell() {
  const [view, setView] = useState<ViewMode>("overview");
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [clock, setClock] = useState<string>("");
  const [clientToday, setClientToday] = useState<string>("2026-12-02");

  const { nowPlayingTitle, nowPlayingArtist, isPlaying, bars } = useMusic();

  const loadDashboard = useCallback(async (forceRefresh = false) => {
    try {
      const data = await api.getDashboard(forceRefresh);
      setDashboard(data);
      setBackendError(null);
    } catch (err) {
      setBackendError(
        err instanceof Error ? err.message : "Failed to connect to college-os backend"
      );
    } finally {
      setLoading(false);
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getDashboard(false)
      .then((data) => {
        if (!active) return;
        setDashboard(data);
        setBackendError(null);
      })
      .catch((err) => {
        if (!active) return;
        setBackendError(
          err instanceof Error ? err.message : "Failed to connect to college-os backend"
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const update = () => {
      setClock(
        new Date().toLocaleTimeString("en-US", {
          hour12: false,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
      setClientToday(getLocalToday());
    };
    const initTimer = window.setTimeout(update, 0);
    const t = window.setInterval(update, 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (!dashboard?.auth.auth_in_progress) return;
    const poller = window.setInterval(async () => {
      try {
        const status = await api.getAuthStatus();
        if (status.connected || !status.auth_in_progress) {
          await loadDashboard(true);
        } else {
          setDashboard((prev) => (prev ? { ...prev, auth: status } : prev));
        }
      } catch {
        // ignore transient poll errors
      }
    }, 1800);
    return () => window.clearInterval(poller);
  }, [dashboard?.auth.auth_in_progress, loadDashboard]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === "Escape" && !paletteOpen && !authModalOpen && view !== "overview") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
          setView("overview");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paletteOpen, authModalOpen, view]);

  const handleConnectGoogle = async () => {
    const res = await api.loginGoogle();
    if (res.connected) {
      await loadDashboard(true);
      return;
    }
    const status = await api.getAuthStatus();
    setDashboard((prev) => (prev ? { ...prev, auth: status } : prev));
  };

  const handleDisconnectGoogle = async () => {
    await api.logoutGoogle();
    await loadDashboard(true);
  };

  const handleRefreshSync = async () => {
    setIsSyncing(true);
    await api.refreshSync();
    await loadDashboard(true);
  };

  const handleCreateEvent = async (payload: Omit<CalendarEvent, "id" | "created_at">) => {
    await api.createEvent(payload);
    await loadDashboard(false);
  };

  const handleDeleteEvent = async (id: number) => {
    await api.deleteEvent(id);
    await loadDashboard(false);
  };

  const handleCreateReminder = async (payload: Omit<ReminderItem, "id" | "created_at">) => {
    await api.createReminder(payload);
    await loadDashboard(false);
  };

  const handleToggleReminder = async (id: number, completed: boolean) => {
    await api.updateReminder(id, { completed });
    await loadDashboard(false);
  };

  const handleDeleteReminder = async (id: number) => {
    await api.deleteReminder(id);
    await loadDashboard(false);
  };

  const handleConvertReminderToEvent = async (id: number) => {
    await api.convertReminderToEvent(id);
    await loadDashboard(false);
  };

  const handleCreateEventFromEmail = async (email: CollegeEmail) => {
    await api.createEvent({
      title: email.subject,
      date: dashboard?.today || clientToday,
      time: "09:00",
      category: "deadline",
      location: "College Notice",
      description: email.snippet,
    });
    await loadDashboard(false);
  };

  const handleCreateHobby = async (payload: {
    name: string;
    category: string;
    target_per_week: number;
    status: string;
    notes?: string;
    tasks?: HobbyTask[];
  }) => {
    await api.createHobby(payload);
    await loadDashboard(false);
  };

  const handleCheckinHobby = async (id: number) => {
    await api.checkinHobby(id);
    await loadDashboard(false);
  };

  const handleUpdateHobby = async (
    id: number,
    payload: Partial<Omit<HobbyItem, "id" | "created_at">>
  ) => {
    await api.updateHobby(id, payload);
    await loadDashboard(false);
  };

  const handleDeleteHobby = async (id: number) => {
    await api.deleteHobby(id);
    await loadDashboard(false);
  };

  const handleSaveCourseNote = async (
    courseId: string,
    courseName: string,
    content: string
  ) => {
    await api.upsertCourseNote(courseId, courseName, content);
    await loadDashboard(false);
  };

  const auth = dashboard?.auth || DEFAULT_AUTH;
  const today = dashboard?.today || clientToday;

  const navCards: Array<{
    id: Exclude<ViewMode, "overview">;
    title: string;
    subtitle: string;
    badge: string;
    urgent?: boolean;
    icon: React.ComponentType<{ className?: string }>;
    isMusic?: boolean;
  }> = [
    {
      id: "coursework",
      title: "Coursework",
      subtitle: auth.connected
        ? `${dashboard?.counts.courses ?? 0} active courses • Classroom sync`
        : "Connect Google Classroom to sync deadlines",
      badge: `${dashboard?.counts.pending_assignments ?? 0} DUE`,
      urgent: (dashboard?.counts.pending_assignments ?? 0) > 0,
      icon: BookOpen,
    },
    {
      id: "hobbies",
      title: "Hobbies",
      subtitle: "Streak trackers & personal project Kanban",
      badge: `${dashboard?.counts.hobbies ?? 0} ACTIVE`,
      icon: Compass,
    },
    {
      id: "reminders",
      title: "Reminders",
      subtitle: auth.connected
        ? `Tasks + ${dashboard?.counts.college_emails ?? 0} filtered college emails`
        : "Daily reminders + college Gmail feed",
      badge: `${dashboard?.counts.active_reminders ?? 0} OPEN`,
      urgent: (dashboard?.today_reminders?.filter((r) => !r.completed).length ?? 0) > 0,
      icon: Bell,
    },
    {
      id: "music",
      title: "Music",
      subtitle: isPlaying
        ? `Playing: ${nowPlayingTitle} — ${nowPlayingArtist}`
        : "Limusic YouTube Music client & focus radio",
      badge: isPlaying ? "PLAYING" : "LIMUSIC",
      icon: Disc3,
      isMusic: true,
    },
  ];

  return (
    <div className="dot-matrix-bg min-h-screen lg:h-screen lg:overflow-hidden text-[#D4BE98] flex flex-col p-4 sm:p-6">
      {backendError && (
        <div className="mb-3 flex items-center justify-between rounded-xl border border-[#E78A4E]/50 bg-[#E78A4E]/15 px-4 py-2 font-mono-tech text-xs text-[#E78A4E]">
          <span>BACKEND OFFLINE // {backendError}</span>
          <button
            type="button"
            onClick={() => void loadDashboard(false)}
            className="flex items-center gap-1 rounded-full border border-[#D4BE98]/25 px-2.5 py-0.5 text-[#D4BE98] hover:bg-[#D4BE98]/10"
          >
            <RefreshCw className="h-3 w-3" /> RETRY
          </button>
        </div>
      )}

      <AnimatePresence mode="wait">
        {view === "overview" ? (
          <motion.main
            key="overview"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="grid flex-1 min-h-0 grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12"
          >
            {/* LEFT COLUMN (~58%): CALENDAR Widget + Bottom Auto-Scrolling Carousel */}
            <div className="flex min-h-0 flex-col gap-4 lg:col-span-7">
              <div className="flex-[76] min-h-[430px] lg:min-h-0">
                <CalendarWidget
                  today={today}
                  events={dashboard?.events || []}
                  assignments={dashboard?.assignments || []}
                  reminders={dashboard?.reminders || []}
                  onCreateEvent={handleCreateEvent}
                  onDeleteEvent={handleDeleteEvent}
                  onJumpToCoursework={() => setView("coursework")}
                />
              </div>

              <div className="flex-[18] min-h-[82px] lg:max-h-[108px]">
                <TickerCarousel
                  connected={auth.connected}
                  earliestAssignment={dashboard?.earliest_assignment || null}
                  todayReminders={dashboard?.today_reminders || []}
                  onClickAssignment={() => setView("coursework")}
                  onClickReminder={() => setView("reminders")}
                  onClickConnect={() => setAuthModalOpen(true)}
                />
              </div>
            </div>

            {/* RIGHT COLUMN (~42%): Top-Right Connection Ring + 4 Stacked Navigation Cards */}
            <div className="flex min-h-0 flex-col gap-4 lg:col-span-5">
              <div className="flex items-center justify-between gap-3 pt-0.5">
                <div className="flex items-center gap-2.5">
                  <span className="font-dot text-sm tracking-[0.2em] text-[#D4BE98]">
                    COLLEGE-OS
                  </span>
                  <span className="hidden sm:inline font-mono-tech text-[11px] text-[#9B8B70]">
                    {clock || "--:--:--"}
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaletteOpen(true)}
                    className="flex items-center gap-1.5 rounded-full border border-[#D4BE98]/20 bg-[#1B1E20]/90 px-3 py-1.5 font-mono-tech text-[11px] text-[#9B8B70] transition hover:border-[#E78A4E]/60 hover:text-[#D4BE98]"
                  >
                    <Command className="h-3 w-3" />
                    <span>K</span>
                  </button>

                  <ConnectionRing
                    auth={auth}
                    isSyncing={isSyncing || loading}
                    isOpen={authModalOpen}
                    onOpenChange={setAuthModalOpen}
                    onConnect={handleConnectGoogle}
                    onDisconnect={handleDisconnectGoogle}
                    onRefresh={handleRefreshSync}
                  />
                </div>
              </div>

              <div className="grid flex-1 min-h-0 grid-rows-4 gap-3.5">
                {navCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setView(card.id)}
                      style={
                        card.isMusic && isPlaying
                          ? { boxShadow: "inset 0 0 60px rgba(231, 138, 78, 0.14)" }
                          : undefined
                      }
                      className="dot-matrix-surface group relative flex items-center justify-between gap-4 rounded-2xl px-5 py-4 text-left transition-all duration-200 hover:border-[#E78A4E]/60 hover:bg-[#1F2325] hover:shadow-[0_0_28px_rgba(231,138,78,0.08)] active:scale-[0.995]"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D4BE98]/15 bg-[#141617]/75 text-[#D4BE98] transition group-hover:border-[#E78A4E]/50 group-hover:text-[#E78A4E]">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-dot text-xl sm:text-2xl tracking-wider text-[#D4BE98]">
                              {card.title}
                            </span>
                            {card.urgent && (
                              <span className="h-2 w-2 rounded-full bg-[#E78A4E]" />
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[#9B8B70]">
                            {card.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        {card.id === "music" && isPlaying ? (
                          <div className="hidden sm:flex items-end gap-[3px] h-5 px-2">
                            {bars.slice(0, 6).map((b, i) => (
                              <span
                                key={i}
                                className="w-[3px] rounded-full bg-[#E78A4E] transition-all duration-75"
                                style={{ height: `${Math.max(4, Math.round(b * 20))}px` }}
                              />
                            ))}
                          </div>
                        ) : (
                          <span
                            className={`rounded-full border px-2.5 py-1 font-mono-tech text-[10px] tracking-wider ${
                              card.urgent
                                ? "border-[#E78A4E]/55 bg-[#E78A4E]/15 text-[#E78A4E]"
                                : "border-[#D4BE98]/15 bg-[#141617]/65 text-[#9B8B70]"
                            }`}
                          >
                            {card.badge}
                          </span>
                        )}
                        <ArrowUpRight className="h-4 w-4 text-[#9B8B70] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#E78A4E]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.main>
        ) : (
          <motion.div
            key={view}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="flex flex-1 min-h-0 flex-col gap-4"
          >
            <header className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setView("overview")}
                  className="flex items-center gap-2 rounded-full border border-[#D4BE98]/20 bg-[#1B1E20] px-3.5 py-2 font-mono-tech text-xs text-[#D4BE98] transition hover:border-[#E78A4E]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  OVERVIEW
                </button>

                <div>
                  <h1 className="font-dot text-2xl tracking-[0.14em] uppercase text-[#D4BE98] leading-none">
                    {view}
                  </h1>
                  <div className="mt-1 flex flex-col gap-[2px]">
                    <div className="h-[2px] w-28 bg-[#D4BE98]/80" />
                    <div className="h-[2px] w-16 bg-[#E78A4E]" />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="hidden md:flex items-center gap-1 rounded-full border border-[#D4BE98]/15 bg-[#1B1E20]/90 p-1 font-mono-tech text-[11px]">
                  {(["coursework", "hobbies", "reminders", "music"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setView(tab)}
                      className={`rounded-full px-3 py-1 uppercase transition ${
                        view === tab
                          ? "bg-[#E78A4E] text-[#141617] font-semibold"
                          : "text-[#9B8B70] hover:text-[#D4BE98]"
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setPaletteOpen(true)}
                  className="flex items-center gap-1.5 rounded-full border border-[#D4BE98]/20 bg-[#1B1E20]/90 px-3 py-1.5 font-mono-tech text-[11px] text-[#9B8B70] transition hover:border-[#E78A4E]/60 hover:text-[#D4BE98]"
                >
                  <Command className="h-3 w-3" />
                  <span>K</span>
                </button>

                <ConnectionRing
                  auth={auth}
                  isSyncing={isSyncing}
                  isOpen={authModalOpen}
                  onOpenChange={setAuthModalOpen}
                  onConnect={handleConnectGoogle}
                  onDisconnect={handleDisconnectGoogle}
                  onRefresh={handleRefreshSync}
                />
              </div>
            </header>

            {view === "coursework" && (
              <CourseworkView
                connected={auth.connected}
                courses={dashboard?.courses || []}
                assignments={dashboard?.assignments || []}
                courseNotes={dashboard?.course_notes || []}
                error={dashboard?.errors?.assignments || dashboard?.errors?.courses || null}
                enableUrl={
                  dashboard?.error_links?.assignments || dashboard?.error_links?.courses || null
                }
                isSyncing={isSyncing}
                onSaveNote={handleSaveCourseNote}
                onConnect={() => setAuthModalOpen(true)}
                onRetrySync={handleRefreshSync}
              />
            )}

            {view === "hobbies" && (
              <HobbiesView
                hobbies={dashboard?.hobbies || []}
                onCreateHobby={handleCreateHobby}
                onCheckinHobby={handleCheckinHobby}
                onUpdateHobby={handleUpdateHobby}
                onDeleteHobby={handleDeleteHobby}
              />
            )}

            {view === "reminders" && (
              <RemindersView
                today={today}
                connected={auth.connected}
                reminders={dashboard?.reminders || []}
                emails={dashboard?.emails || []}
                emailError={dashboard?.errors?.emails || null}
                emailEnableUrl={dashboard?.error_links?.emails || null}
                isSyncing={isSyncing}
                onCreateReminder={handleCreateReminder}
                onToggleReminder={handleToggleReminder}
                onDeleteReminder={handleDeleteReminder}
                onConvertReminderToEvent={handleConvertReminderToEvent}
                onCreateEventFromEmail={handleCreateEventFromEmail}
                onConnect={() => setAuthModalOpen(true)}
                onRetrySync={handleRefreshSync}
              />
            )}

            {view === "music" && <MusicView />}
          </motion.div>
        )}
      </AnimatePresence>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={(nextView) => setView(nextView)}
        onOpenAuth={() => setAuthModalOpen(true)}
        data={dashboard}
      />
    </div>
  );
}

export function CollegeOSApp() {
  return (
    <MusicProvider>
      <CollegeOSShell />
    </MusicProvider>
  );
}
