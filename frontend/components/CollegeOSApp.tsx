"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
  Settings2,
  Shield,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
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
import { SettingsProvider, useSettings } from "@/lib/settings";
import { CalendarWidget } from "./CalendarWidget";
import { Constellation } from "./Constellation";
import { SettingsPanel } from "./SettingsPanel";
import { SetupWizard } from "./SetupWizard";
import { FocusButton, FocusProvider } from "./FocusSession";
import { NavCardLoop } from "./NavCardLoop";
import { useMusicBars } from "@/lib/musicBars";

/** Tiny "now playing" meter; the only part of the overview that updates every frame. */
function NowPlayingBars() {
  const bars = useMusicBars();
  return (
    <div className="hidden sm:flex items-end gap-[3px] h-5 px-1">
      {bars.slice(0, 6).map((b, i) => (
        <span key={i} className="w-[3px] rounded-full bg-cos-accent transition-all duration-75" style={{ height: `${Math.max(4, Math.round(b * 20))}px` }} />
      ))}
    </div>
  );
}
import { TiltCard } from "./TiltCard";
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState("");
  const [setupOpen, setSetupOpen] = useState(false);
  const [shieldBlocked, setShieldBlocked] = useState<number | null>(null);
  const { get: getSetting } = useSettings();
  const layout = getSetting<string>("overview.layout");
  const motionSetting = getSetting<"full" | "reduced" | "off">("workbench.motion");
  const clockFormat = getSetting<string>("overview.clockFormat");
  const greetingName = getSetting<string>("overview.greetingName");
  const graphNodes = getSetting<string[]>("overview.graphNodes");
  const graphLabels = getSetting<"smart" | "all" | "hover">("overview.graphLabels");
  const showTicker = getSetting<boolean>("overview.showTicker");
  const tiltOn = motionSetting === "full";

  const openSettings = useCallback((query = "") => {
    setSettingsQuery(query);
    setSettingsOpen(true);
  }, []);

  const { nowPlayingTitle, nowPlayingArtist, isPlaying } = useMusic();

  // Every dashboard load gets a sequence number. A slow full sync that finishes after a
  // quicker reload (for example after a delete) must not put deleted items back on screen.
  const dashSeq = useRef(0);
  const [staleBump, setStaleBump] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDashboard = useCallback(async (forceRefresh = false, localOnly = false) => {
    const seq = ++dashSeq.current;
    try {
      const data = await api.getDashboard(forceRefresh, localOnly);
      if (seq !== dashSeq.current) {
        // Superseded. If this was a Google sync, its fresh data is now cached on the
        // backend, so pull it in with a quick local reload.
        if (!localOnly) setStaleBump((n) => n + 1);
        return;
      }
      setDashboard(data);
      setBackendError(null);
    } catch (err) {
      if (seq !== dashSeq.current) return;
      setBackendError(
        err instanceof Error ? err.message : "Failed to connect to college-os backend"
      );
    } finally {
      if (seq === dashSeq.current) {
        setLoading(false);
        setIsSyncing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (staleBump > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state is only set after the fetch resolves
      void loadDashboard(false, true);
      return;
    }
    // Launch: show what is saved locally (signed-in account, last Classroom and Gmail data) at
    // once, then refresh from Google in the background.
    let cancelled = false;
    void (async () => {
      await loadDashboard(false, true);
      if (!cancelled) {
        setIsSyncing(true);
        await loadDashboard(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadDashboard, staleBump]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  /**
   * Run a change against the local backend: apply it on screen straight away, report
   * failures in a notice instead of crashing, and reload local data afterwards.
   * A 404 on delete means the item is already gone, which is what the user wanted.
   */
  const mutate = useCallback(
    async (
      action: () => Promise<unknown>,
      optimistic?: (d: DashboardData) => DashboardData,
      opts?: { ignoreNotFound?: boolean }
    ) => {
      if (optimistic) setDashboard((prev) => (prev ? optimistic(prev) : prev));
      try {
        await action();
      } catch (err) {
        const gone = opts?.ignoreNotFound && err instanceof ApiError && err.status === 404;
        if (!gone) setNotice(err instanceof Error ? err.message : "Something went wrong");
      }
      await loadDashboard(false, true);
    },
    [loadDashboard]
  );

  useEffect(() => {
    const update = () => {
      setClock(
        new Date().toLocaleTimeString("en-US", {
          hour12: clockFormat === "12h",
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
  }, [clockFormat]);

  // First run: no Google app configured yet → open setup once.
  const credentialsConfigured = dashboard?.auth.credentials_configured;
  useEffect(() => {
    if (credentialsConfigured !== false) return;
    try {
      if (window.localStorage.getItem("college-os.setup-dismissed") === "1") return;
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- open the first-run wizard
    setSetupOpen(true);
  }, [credentialsConfigured]);

  // Shield counter in the header (desktop app only).
  useEffect(() => {
    const bridge = window.collegeOSDesktop;
    if (!bridge?.shield) return;
    let alive = true;
    const poll = () =>
      bridge.shield
        ?.status()
        .then((st) => alive && setShieldBlocked(st.enabled ? st.blockedCount : null))
        .catch(() => {});
    void poll();
    const id = window.setInterval(poll, 5000);
    return () => {
      alive = false;
      window.clearInterval(id);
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
      } else if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        openSettings();
      } else if (e.key === "Escape" && !paletteOpen && !authModalOpen && !settingsOpen && !setupOpen && view !== "overview") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
          setView("overview");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paletteOpen, authModalOpen, settingsOpen, setupOpen, view, openSettings]);

  const handleConnectGoogle = async () => {
    try {
      const res = await api.loginGoogle();
      if (res.connected) {
        await loadDashboard(true);
        return;
      }
      const status = await api.getAuthStatus();
      setDashboard((prev) => (prev ? { ...prev, auth: status } : prev));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not start Google sign-in");
    }
  };

  const handleDisconnectGoogle = async () => {
    try {
      await api.logoutGoogle();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not disconnect Google");
    }
    await loadDashboard(true);
  };

  const handleRefreshSync = async () => {
    setIsSyncing(true);
    try {
      await api.refreshSync();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Sync failed");
    }
    await loadDashboard(true);
  };

  const withoutReminder = (d: DashboardData, id: number): DashboardData => ({
    ...d,
    reminders: d.reminders.filter((r) => r.id !== id),
    today_reminders: d.today_reminders.filter((r) => r.id !== id),
  });

  const handleCreateEvent = (payload: Omit<CalendarEvent, "id" | "created_at">) =>
    mutate(() => api.createEvent(payload));

  const handleDeleteEvent = (id: number) =>
    mutate(
      () => api.deleteEvent(id),
      (d) => ({ ...d, events: d.events.filter((e) => e.id !== id) }),
      { ignoreNotFound: true }
    );

  const handleCreateReminder = (payload: Omit<ReminderItem, "id" | "created_at">) =>
    mutate(() => api.createReminder(payload));

  const handleToggleReminder = (id: number, completed: boolean) =>
    mutate(
      () => api.updateReminder(id, { completed }),
      (d) => {
        const flip = (r: ReminderItem) => (r.id === id ? { ...r, completed } : r);
        return { ...d, reminders: d.reminders.map(flip), today_reminders: d.today_reminders.map(flip) };
      }
    );

  const handleDeleteReminder = (id: number) =>
    mutate(() => api.deleteReminder(id), (d) => withoutReminder(d, id), { ignoreNotFound: true });

  // Converting copies the reminder into the calendar; the reminder itself stays.
  const handleConvertReminderToEvent = (id: number) => mutate(() => api.convertReminderToEvent(id));

  const handleCreateEventFromEmail = (email: CollegeEmail) =>
    mutate(() =>
      api.createEvent({
        title: email.subject,
        date: dashboard?.today || clientToday,
        time: "09:00",
        category: "deadline",
        location: "College Notice",
        description: email.snippet,
      })
    );

  const handleCreateHobby = (payload: {
    name: string;
    category: string;
    target_per_week: number;
    status: string;
    notes?: string;
    tasks?: HobbyTask[];
  }) => mutate(() => api.createHobby(payload));

  const handleCheckinHobby = (id: number) => mutate(() => api.checkinHobby(id));

  const handleUpdateHobby = (id: number, payload: Partial<Omit<HobbyItem, "id" | "created_at">>) =>
    mutate(
      () => api.updateHobby(id, payload),
      (d) => ({ ...d, hobbies: d.hobbies.map((h) => (h.id === id ? { ...h, ...payload } : h)) })
    );

  const handleDeleteHobby = (id: number) =>
    mutate(
      () => api.deleteHobby(id),
      (d) => ({ ...d, hobbies: d.hobbies.filter((h) => h.id !== id) }),
      { ignoreNotFound: true }
    );

  const handleSaveCourseNote = (courseId: string, courseName: string, content: string) =>
    mutate(() => api.upsertCourseNote(courseId, courseName, content));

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
        : "YouTube Music client & focus radio",
      badge: isPlaying ? "PLAYING" : "",
      icon: Disc3,
      isMusic: true,
    },
  ];

  const greeting = (() => {
    const h = new Date().getHours();
    const part = h < 5 ? "Late night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    return greetingName ? `${part}, ${greetingName}` : part;
  })();

  const openFromGraph = useCallback((v: ViewMode) => setView(v), []);

  const headerControls = (
    <div className="flex items-center gap-2">
      {shieldBlocked !== null && (
        <button
          type="button"
          onClick={() => openSettings("shield")}
          title="Shield: ads and trackers blocked this session"
          className="hidden sm:flex items-center gap-1 rounded-full border border-cos-fg/15 bg-cos-surface/90 px-2.5 py-1.5 font-mono-tech text-[10px] text-cos-muted hover:text-cos-fg"
        >
          <Shield className="h-3 w-3 text-cos-accent" />
          {shieldBlocked}
        </button>
      )}
      <FocusButton />
      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        aria-label="Command palette"
        className="flex items-center gap-1.5 rounded-full border border-cos-fg/20 bg-cos-surface/90 px-3 py-1.5 font-mono-tech text-[11px] text-cos-muted transition hover:border-cos-accent/60 hover:text-cos-fg"
      >
        <Command className="h-3 w-3" />
        <span>K</span>
      </button>
      <button
        type="button"
        onClick={() => openSettings()}
        aria-label="Settings"
        title="Settings (Cmd/Ctrl + ,)"
        className="flex h-8 w-8 items-center justify-center rounded-full border border-cos-fg/20 bg-cos-surface/90 text-cos-muted transition hover:border-cos-accent/60 hover:text-cos-fg"
      >
        <Settings2 className="h-3.5 w-3.5" />
      </button>
      <ConnectionRing
        auth={auth}
        isSyncing={isSyncing || loading}
        isOpen={authModalOpen}
        onOpenChange={setAuthModalOpen}
        onConnect={handleConnectGoogle}
        onDisconnect={handleDisconnectGoogle}
        onRefresh={handleRefreshSync}
        onOpenSetup={() => setSetupOpen(true)}
      />
    </div>
  );

  const renderNavCard = (card: (typeof navCards)[number], compact: boolean, clone = false) => {
    const Icon = card.icon;
    return (
      <TiltCard
        key={clone ? `clone-${card.id}` : card.id}
        enabled={tiltOn}
        type="button"
        onClick={() => setView(card.id)}
        data-testid={clone ? undefined : `nav-${card.id}`}
        tabIndex={clone ? -1 : undefined}
        style={card.isMusic && isPlaying ? { boxShadow: "inset 0 0 60px color-mix(in srgb, var(--cos-accent) 14%, transparent)" } : undefined}
        className={`dot-matrix-surface cos-density-pad group relative flex items-center justify-between gap-3 rounded-2xl text-left hover:border-cos-accent/60 active:scale-[0.99] ${
          compact ? "mr-3 w-[300px] shrink-0 px-4 py-3" : "cos-float px-5 py-4"
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className={`flex shrink-0 items-center justify-center rounded-xl border border-cos-fg/15 bg-cos-bg/75 text-cos-fg transition group-hover:border-cos-accent/50 group-hover:text-cos-accent ${compact ? "h-9 w-9" : "h-11 w-11"}`}>
            <Icon className={compact ? "h-4 w-4" : "h-5 w-5"} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={`font-dot tracking-wider text-cos-fg ${compact ? "text-lg" : "text-xl sm:text-2xl"}`}>{card.title}</span>
              {card.urgent && <span className="h-2 w-2 rounded-full bg-cos-accent" />}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-cos-muted">{card.subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {card.id === "music" && isPlaying ? (
            <NowPlayingBars />
          ) : card.badge ? (
            <span
              className={`rounded-full border px-2 py-0.5 font-mono-tech text-[10px] tracking-wider ${
                card.urgent ? "border-cos-accent/55 bg-cos-accent/15 text-cos-accent" : "border-cos-fg/15 bg-cos-bg/65 text-cos-muted"
              }`}
            >
              {card.badge}
            </span>
          ) : null}
          {!compact && (
            <ArrowUpRight className="h-4 w-4 text-cos-muted transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-cos-accent" />
          )}
        </div>
      </TiltCard>
    );
  };

  const pendingSoon = (dashboard?.assignments || []).filter((a) => !a.is_submitted && a.is_upcoming).length;

  return (
    <div className="dot-matrix-bg relative min-h-screen lg:h-screen lg:overflow-hidden text-cos-fg flex flex-col p-4 sm:p-6">
      <div className="cos-aurora" aria-hidden />
      {backendError && (
        <div className="relative z-10 mb-3 flex items-center justify-between rounded-xl border border-cos-accent/50 bg-cos-accent/15 px-4 py-2 font-mono-tech text-xs text-cos-accent">
          <span>BACKEND OFFLINE // {backendError}</span>
          <button
            type="button"
            onClick={() => void loadDashboard(false)}
            className="flex items-center gap-1 rounded-full border border-cos-fg/25 px-2.5 py-0.5 text-cos-fg hover:bg-cos-fg/10"
          >
            <RefreshCw className="h-3 w-3" /> RETRY
          </button>
        </div>
      )}

      <AnimatePresence mode="wait">
        {view === "overview" ? (
          <motion.main
            key={`overview-${layout}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="relative z-10 grid flex-1 min-h-0 grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12"
            data-testid={`overview-${layout}`}
          >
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
              {showTicker && (
                <div className="flex-[18] min-h-[82px] lg:max-h-[108px]">
                  <TickerCarousel
                    connected={auth.connected}
                    earliestAssignment={dashboard?.earliest_assignment || null}
                    todayReminders={dashboard?.today_reminders || []}
                    onClickAssignment={() => setView("coursework")}
                    onClickReminder={() => setView("reminders")}
                    onClickConnect={() => (auth.credentials_configured ? setAuthModalOpen(true) : setSetupOpen(true))}
                  />
                </div>
              )}
            </div>

            <div className="flex min-h-0 flex-col gap-4 lg:col-span-5">
              <div className="flex items-center justify-between gap-3 pt-0.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="font-dot text-sm tracking-[0.2em] text-cos-fg">COLLEGE-OS</span>
                    <span className="hidden sm:inline font-mono-tech text-[11px] text-cos-muted">{clock || "--:--:--"}</span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-cos-muted" data-testid="greeting">{greeting}</p>
                </div>
                {headerControls}
              </div>

              {layout === "constellation" ? (
                <>
                  <section className="dot-matrix-surface cos-solid-surface relative flex min-h-[300px] flex-1 flex-col overflow-hidden rounded-2xl">
                    <div className="pointer-events-none absolute left-4 right-4 top-3 z-10 flex items-center justify-between font-mono-tech text-[10px] tracking-[0.18em] text-cos-muted">
                      <span>CONSTELLATION</span>
                      <span className="flex items-center gap-3">
                        <span className="flex items-center gap-1.5">
                          <span className="glyph-dot" data-hot="true" /> DUE SOON
                        </span>
                        <span>{pendingSoon} PENDING</span>
                      </span>
                    </div>
                    <div className="min-h-0 flex-1">
                      <Constellation
                        data={dashboard}
                        today={today}
                        show={graphNodes}
                        labels={graphLabels}
                        motion={motionSetting}
                        greetingName={greetingName}
                        onOpen={openFromGraph}
                      />
                    </div>
                    {!auth.connected && (
                      <div className="pointer-events-auto absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
                        <button
                          type="button"
                          onClick={() => (auth.credentials_configured ? setAuthModalOpen(true) : setSetupOpen(true))}
                          className="rounded-full border border-cos-accent/60 bg-cos-surface/90 px-3 py-1 font-mono-tech text-[10px] tracking-wider text-cos-accent hover:bg-cos-accent hover:text-cos-bg"
                        >
                          CONNECT GOOGLE TO FILL YOUR GRAPH
                        </button>
                      </div>
                    )}
                  </section>
                  {/* The four sections loop endlessly, like the LIVE ticker: scroll them by hand with a touchpad, wheel or drag. */}
                  <NavCardLoop
                    testId="nav-rail"
                    renderCards={(clone) => navCards.map((c) => renderNavCard(c, true, clone))}
                  />
                </>
              ) : (
                <div className="grid flex-1 min-h-0 grid-rows-4 gap-3.5">{navCards.map((c) => renderNavCard(c, false))}</div>
              )}
            </div>
          </motion.main>
        ) : (
          <motion.div
            key={view}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="relative z-10 flex flex-1 min-h-0 flex-col gap-4"
          >
            <header className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setView("overview")}
                  className="flex items-center gap-2 rounded-full border border-cos-fg/20 bg-cos-surface px-3.5 py-2 font-mono-tech text-xs text-cos-fg transition hover:border-cos-accent"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  OVERVIEW
                </button>

                <div>
                  <h1 className="font-dot text-2xl tracking-[0.14em] uppercase text-cos-fg leading-none">
                    {view}
                  </h1>
                  <div className="mt-1 flex flex-col gap-[2px]">
                    <div className="h-[2px] w-28 bg-cos-fg/80" />
                    <div className="h-[2px] w-16 bg-cos-accent" />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="hidden md:flex items-center gap-1 rounded-full border border-cos-fg/15 bg-cos-surface/90 p-1 font-mono-tech text-[11px]">
                  {(["coursework", "hobbies", "reminders", "music"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setView(tab)}
                      className={`rounded-full px-3 py-1 uppercase transition ${
                        view === tab
                          ? "bg-cos-accent text-cos-bg font-semibold"
                          : "text-cos-muted hover:text-cos-fg"
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                {headerControls}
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
                onConnect={() => (auth.credentials_configured ? setAuthModalOpen(true) : setSetupOpen(true))}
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
                onConnect={() => (auth.credentials_configured ? setAuthModalOpen(true) : setSetupOpen(true))}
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
        onOpenSettings={openSettings}
        onOpenSetup={() => setSetupOpen(true)}
        data={dashboard}
      />

      <SettingsPanel
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onOpenSetup={() => {
          setSettingsOpen(false);
          setSetupOpen(true);
        }}
        initialQuery={settingsQuery}
      />

      <AnimatePresence>
        {notice && (
          <motion.div
            role="alert"
            data-testid="notice"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-6 left-1/2 z-[80] flex max-w-md -translate-x-1/2 items-center gap-3 rounded-2xl border border-cos-accent/40 bg-cos-surface/95 px-4 py-2.5 text-xs text-cos-fg shadow-xl backdrop-blur"
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-cos-accent" />
            <span className="min-w-0 flex-1">{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="font-mono-tech text-[10px] uppercase text-cos-muted hover:text-cos-accent"
            >
              Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <SetupWizard
        open={setupOpen}
        onClose={() => {
          setSetupOpen(false);
          try {
            window.localStorage.setItem("college-os.setup-dismissed", "1");
          } catch {
            // ignore
          }
        }}
        onChanged={() => void loadDashboard(true)}
      />
    </div>
  );
}

export function CollegeOSApp() {
  return (
    <SettingsProvider>
      <MusicProvider>
        <FocusProvider>
          <CollegeOSShell />
        </FocusProvider>
      </MusicProvider>
    </SettingsProvider>
  );
}
