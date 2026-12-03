"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Flag, Pause, Play, RotateCcw, SkipForward, Timer, X } from "lucide-react";

/**
 * Focus session: stopwatch, customisable pomodoro and a meditation timer.
 * Silent by design (no music or sounds): the end of a phase shows on screen and in the tab title.
 * Times are computed from timestamps, so they stay right even if the tab sleeps, and the state is
 * kept in localStorage so a reload doesn't lose a running session.
 */

type Tab = "stopwatch" | "pomodoro" | "timer";
type Phase = "focus" | "short" | "long";

interface PomodoroConfig {
  focus: number; // minutes
  short: number;
  long: number;
  rounds: number; // focus rounds before a long break
  autoStart: boolean;
}

interface FocusState {
  tab: Tab;
  sw: { running: boolean; startedAt: number | null; before: number; laps: number[] };
  pomo: {
    config: PomodoroConfig;
    phase: Phase;
    round: number;
    running: boolean;
    endsAt: number | null;
    remaining: number; // ms, used while paused
    completed: number; // focus sessions finished today
  };
  med: { minutes: number; running: boolean; endsAt: number | null; remaining: number; done: boolean };
}

const KEY = "college-os.focus.v1";
const DEFAULT_CONFIG: PomodoroConfig = { focus: 25, short: 5, long: 15, rounds: 4, autoStart: false };
const MED_PRESETS = [3, 5, 10, 15, 20];

const phaseMinutes = (c: PomodoroConfig, p: Phase) => (p === "focus" ? c.focus : p === "short" ? c.short : c.long);

function initialState(): FocusState {
  return {
    tab: "pomodoro",
    sw: { running: false, startedAt: null, before: 0, laps: [] },
    pomo: {
      config: DEFAULT_CONFIG,
      phase: "focus",
      round: 1,
      running: false,
      endsAt: null,
      remaining: DEFAULT_CONFIG.focus * 60_000,
      completed: 0,
    },
    med: { minutes: 10, running: false, endsAt: null, remaining: 10 * 60_000, done: false },
  };
}

function loadState(): FocusState {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return initialState();
    const parsed = JSON.parse(raw) as FocusState;
    const base = initialState();
    return {
      ...base,
      ...parsed,
      sw: { ...base.sw, ...parsed.sw },
      pomo: { ...base.pomo, ...parsed.pomo, config: { ...DEFAULT_CONFIG, ...parsed.pomo?.config } },
      med: { ...base.med, ...parsed.med },
    };
  } catch {
    return initialState();
  }
}

export function formatMs(ms: number, withTenths = false): string {
  const clamped = Math.max(0, ms);
  const total = withTenths ? Math.floor(clamped / 100) : Math.ceil(clamped / 1000) * 10;
  const tenths = total % 10;
  const secs = Math.floor(total / 10);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const core = h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return withTenths ? `${core}.${tenths}` : core;
}

interface FocusCtx {
  state: FocusState;
  now: number;
  open: boolean;
  setOpen: (v: boolean) => void;
  update: (fn: (s: FocusState) => FocusState) => void;
  flash: string | null;
}

const Ctx = createContext<FocusCtx | null>(null);

export function FocusProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<FocusState>(initialState);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(0);
  const [open, setOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const titleRef = useRef<string | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore once on mount (client only)
    setState(loadState());
    setLoaded(true);
    setNow(Date.now());
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // storage full or blocked: the session still works for this visit
    }
  }, [state, loaded]);

  const anyRunning = state.sw.running || state.pomo.running || state.med.running;
  useEffect(() => {
    if (!anyRunning) return;
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [anyRunning]);

  // Any user action counts as having seen the message.
  const update = useCallback((fn: (s: FocusState) => FocusState) => {
    setNow(Date.now());
    setFlash(null);
    setState((s) => fn(s));
  }, []);

  // Phase / timer completion.
  useEffect(() => {
    if (!now) return;
    const { pomo, med } = state;
    if (pomo.running && pomo.endsAt !== null && now >= pomo.endsAt) {
      const finishedFocus = pomo.phase === "focus";
      const nextPhase: Phase = finishedFocus ? (pomo.round % pomo.config.rounds === 0 ? "long" : "short") : "focus";
      const nextRound = finishedFocus ? pomo.round : pomo.round + 1;
      const len = phaseMinutes(pomo.config, nextPhase) * 60_000;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- advancing the pomodoro when time is up
      setFlash(finishedFocus ? "Focus block done. Take a break." : "Break over. Back to focus.");
      setState((s) => ({
        ...s,
        pomo: {
          ...s.pomo,
          phase: nextPhase,
          round: nextRound,
          completed: s.pomo.completed + (finishedFocus ? 1 : 0),
          running: s.pomo.config.autoStart,
          endsAt: s.pomo.config.autoStart ? now + len : null,
          remaining: len,
        },
      }));
    }
    if (med.running && med.endsAt !== null && now >= med.endsAt) {
      setFlash("Meditation complete.");
      setState((s) => ({ ...s, med: { ...s.med, running: false, endsAt: null, remaining: 0, done: true } }));
    }
  }, [now, state]);

  // A silent cue: the tab title blinks for up to a minute; the message stays in the panel until
  // the next action.
  useEffect(() => {
    if (!flash) return;
    if (titleRef.current === null) titleRef.current = document.title;
    const original = titleRef.current;
    let on = true;
    const blink = window.setInterval(() => {
      document.title = on ? `● ${flash}` : original;
      on = !on;
    }, 900);
    const stop = window.setTimeout(() => {
      window.clearInterval(blink);
      document.title = original;
    }, 60_000);
    return () => {
      window.clearInterval(blink);
      window.clearTimeout(stop);
      document.title = original;
      titleRef.current = null;
    };
  }, [flash]);

  const value = useMemo(() => ({ state, now, open, setOpen, update, flash }), [state, now, open, update, flash]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <FocusPanel />
    </Ctx.Provider>
  );
}

function useFocus() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useFocus must be used inside FocusProvider");
  return ctx;
}

function readouts(state: FocusState, now: number) {
  const sw = state.sw.before + (state.sw.running && state.sw.startedAt ? now - state.sw.startedAt : 0);
  const pomo = state.pomo.running && state.pomo.endsAt ? state.pomo.endsAt - now : state.pomo.remaining;
  const med = state.med.running && state.med.endsAt ? state.med.endsAt - now : state.med.remaining;
  return { sw, pomo: Math.max(0, pomo), med: Math.max(0, med) };
}

/** Header button. Shows the live time while something is running. */
export function FocusButton() {
  const { state, now, open, setOpen } = useFocus();
  const r = readouts(state, now);
  const live = state.pomo.running
    ? { label: formatMs(r.pomo), tag: state.pomo.phase === "focus" ? "FOCUS" : "BREAK" }
    : state.med.running
    ? { label: formatMs(r.med), tag: "MEDITATE" }
    : state.sw.running
    ? { label: formatMs(r.sw), tag: "STOPWATCH" }
    : null;

  return (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      aria-label="Focus session"
      aria-expanded={open}
      title="Focus session: stopwatch, pomodoro, meditation timer"
      data-testid="focus-button"
      className={`flex h-8 items-center gap-1.5 rounded-full border bg-cos-surface/90 font-mono-tech text-[11px] transition hover:border-cos-accent/60 hover:text-cos-fg ${
        live ? "border-cos-accent/60 px-3 text-cos-fg" : "w-8 justify-center border-cos-fg/20 text-cos-muted"
      }`}
    >
      <Timer className={`h-3.5 w-3.5 ${live ? "text-cos-accent" : ""}`} />
      {live && (
        <>
          <span className="glyph-dot" data-on="true" data-hot="true" />
          <span className="tabular-nums" data-testid="focus-live">{live.label}</span>
          <span className="hidden text-[9px] tracking-wider text-cos-muted sm:inline">{live.tag}</span>
        </>
      )}
    </button>
  );
}

function Ring({ progress, children, breathe }: { progress: number; children: React.ReactNode; breathe?: boolean }) {
  const R = 78;
  const C = 2 * Math.PI * R;
  return (
    <div className="relative mx-auto flex h-48 w-48 items-center justify-center">
      {breathe && <div className="cos-breathe absolute inset-6 rounded-full border border-cos-accent/40 bg-cos-accent/5" />}
      <svg viewBox="0 0 180 180" className="absolute inset-0 -rotate-90">
        <circle cx="90" cy="90" r={R} fill="none" stroke="var(--cos-fg)" strokeOpacity="0.12" strokeWidth="2" strokeDasharray="1 5" />
        <circle
          cx="90"
          cy="90"
          r={R}
          fill="none"
          stroke="var(--cos-accent)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - Math.min(1, Math.max(0, progress)))}
          style={{ transition: "stroke-dashoffset 0.25s linear" }}
        />
      </svg>
      <div className="relative text-center">{children}</div>
    </div>
  );
}

const btn =
  "flex items-center justify-center gap-1.5 rounded-full border px-4 py-2 font-mono-tech text-[11px] uppercase tracking-wider transition";
const primary = `${btn} border-cos-accent bg-cos-accent text-cos-bg hover:bg-cos-accent-hi`;
const ghost = `${btn} border-cos-fg/20 text-cos-fg hover:border-cos-accent/60`;

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-mono-tech text-[9px] uppercase tracking-wider text-cos-muted">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onChange={(e) => {
          const n = Math.round(Number(e.target.value));
          if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
        className="w-full rounded-lg border border-cos-fg/15 bg-cos-bg/70 px-2 py-1.5 font-mono-tech text-xs text-cos-fg outline-none focus:border-cos-accent"
      />
    </label>
  );
}

function FocusPanel() {
  const { state, now, open, setOpen, update, flash } = useFocus();
  const [showConfig, setShowConfig] = useState(false);
  const r = readouts(state, now);
  const { pomo, med, sw } = state;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  // --- stopwatch
  const swToggle = () =>
    update((s) =>
      s.sw.running
        ? { ...s, sw: { ...s.sw, running: false, before: s.sw.before + (Date.now() - (s.sw.startedAt ?? Date.now())), startedAt: null } }
        : { ...s, sw: { ...s.sw, running: true, startedAt: Date.now() } }
    );
  const swLap = () => update((s) => ({ ...s, sw: { ...s.sw, laps: [r.sw, ...s.sw.laps].slice(0, 50) } }));
  const swReset = () => update((s) => ({ ...s, sw: { running: false, startedAt: null, before: 0, laps: [] } }));

  // --- pomodoro
  const pomoLen = phaseMinutes(pomo.config, pomo.phase) * 60_000;
  const pomoToggle = () =>
    update((s) =>
      s.pomo.running
        ? { ...s, pomo: { ...s.pomo, running: false, remaining: Math.max(0, (s.pomo.endsAt ?? Date.now()) - Date.now()), endsAt: null } }
        : { ...s, pomo: { ...s.pomo, running: true, endsAt: Date.now() + s.pomo.remaining } }
    );
  const pomoReset = () =>
    update((s) => ({
      ...s,
      pomo: { ...s.pomo, running: false, endsAt: null, phase: "focus", round: 1, remaining: s.pomo.config.focus * 60_000 },
    }));
  const pomoSkip = () =>
    update((s) => {
      const finishedFocus = s.pomo.phase === "focus";
      const next: Phase = finishedFocus ? (s.pomo.round % s.pomo.config.rounds === 0 ? "long" : "short") : "focus";
      const len = phaseMinutes(s.pomo.config, next) * 60_000;
      return {
        ...s,
        pomo: {
          ...s.pomo,
          phase: next,
          round: finishedFocus ? s.pomo.round : s.pomo.round + 1,
          running: false,
          endsAt: null,
          remaining: len,
        },
      };
    });
  const setConfig = (patch: Partial<PomodoroConfig>) =>
    update((s) => {
      const config = { ...s.pomo.config, ...patch };
      // A paused/idle phase picks up its new length straight away.
      const remaining = s.pomo.running ? s.pomo.remaining : phaseMinutes(config, s.pomo.phase) * 60_000;
      return { ...s, pomo: { ...s.pomo, config, remaining } };
    });

  // --- meditation
  const medToggle = () =>
    update((s) => {
      if (s.med.running)
        return { ...s, med: { ...s.med, running: false, remaining: Math.max(0, (s.med.endsAt ?? Date.now()) - Date.now()), endsAt: null } };
      const remaining = s.med.done || s.med.remaining <= 0 ? s.med.minutes * 60_000 : s.med.remaining;
      return { ...s, med: { ...s.med, running: true, done: false, endsAt: Date.now() + remaining, remaining } };
    });
  const medSet = (minutes: number) =>
    update((s) => ({ ...s, med: { minutes, running: false, endsAt: null, remaining: minutes * 60_000, done: false } }));
  const breathIn = Math.floor(now / 4000) % 2 === 0;

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "pomodoro", label: "Pomodoro" },
    { id: "stopwatch", label: "Stopwatch" },
    { id: "timer", label: "Meditate" },
  ];

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 z-[65]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
          />
          <motion.section
            role="dialog"
            aria-label="Focus session"
            data-testid="focus-panel"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="dot-matrix-surface fixed right-4 top-16 z-[70] w-[min(380px,calc(100vw-2rem))] rounded-3xl p-5 text-cos-fg shadow-2xl backdrop-blur-xl sm:right-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Timer className="h-4 w-4 text-cos-accent" />
                <span className="font-dot text-sm tracking-[0.2em]">FOCUS SESSION</span>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close focus session" className="rounded-full p-1 text-cos-muted hover:text-cos-fg">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div role="tablist" className="mb-5 grid grid-cols-3 gap-1 rounded-full border border-cos-fg/15 bg-cos-bg/60 p-1">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  type="button"
                  aria-selected={state.tab === t.id}
                  onClick={() => update((s) => ({ ...s, tab: t.id }))}
                  className={`rounded-full py-1.5 font-mono-tech text-[10px] uppercase tracking-wider transition ${
                    state.tab === t.id ? "bg-cos-accent text-cos-bg" : "text-cos-muted hover:text-cos-fg"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {flash && (
              <div role="status" className="mb-4 rounded-xl border border-cos-accent/50 bg-cos-accent/10 px-3 py-2 text-center font-mono-tech text-[11px] text-cos-accent">
                {flash}
              </div>
            )}

            {state.tab === "pomodoro" && (
              <div>
                <Ring progress={1 - r.pomo / pomoLen}>
                  <div className="font-mono-tech text-[10px] uppercase tracking-[0.25em] text-cos-muted">
                    {pomo.phase === "focus" ? "Focus" : pomo.phase === "short" ? "Short break" : "Long break"}
                  </div>
                  <div className="font-dot text-5xl tabular-nums" data-testid="pomodoro-time">{formatMs(r.pomo)}</div>
                  <div className="mt-1 flex justify-center gap-1">
                    {Array.from({ length: pomo.config.rounds }).map((_, i) => {
                      const pos = ((pomo.round - 1) % pomo.config.rounds) + 1;
                      const done = i < pos - (pomo.phase === "focus" ? 1 : 0);
                      return <span key={i} className="glyph-dot" data-on={done} data-hot={i === pos - 1 && pomo.phase === "focus"} />;
                    })}
                  </div>
                </Ring>
                <div className="mt-4 flex justify-center gap-2">
                  <button type="button" onClick={pomoToggle} className={primary}>
                    {pomo.running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {pomo.running ? "Pause" : "Start"}
                  </button>
                  <button type="button" onClick={pomoSkip} className={ghost} aria-label="Skip phase">
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={pomoReset} className={ghost} aria-label="Reset pomodoro">
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-4 flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-wider text-cos-muted">
                  <span>{pomo.completed} focus blocks done</span>
                  <button type="button" onClick={() => setShowConfig((v) => !v)} className="underline-offset-4 hover:text-cos-accent hover:underline">
                    {showConfig ? "Hide settings" : "Customise"}
                  </button>
                </div>
                {showConfig && (
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl border border-cos-fg/12 bg-cos-bg/40 p-3">
                    <NumberField label="Focus (min)" value={pomo.config.focus} min={1} max={180} onChange={(v) => setConfig({ focus: v })} />
                    <NumberField label="Short break (min)" value={pomo.config.short} min={1} max={60} onChange={(v) => setConfig({ short: v })} />
                    <NumberField label="Long break (min)" value={pomo.config.long} min={1} max={90} onChange={(v) => setConfig({ long: v })} />
                    <NumberField label="Rounds before long break" value={pomo.config.rounds} min={1} max={12} onChange={(v) => setConfig({ rounds: v })} />
                    <label className="col-span-2 mt-1 flex items-center gap-2 font-mono-tech text-[10px] uppercase tracking-wider text-cos-muted">
                      <input
                        type="checkbox"
                        checked={pomo.config.autoStart}
                        onChange={(e) => setConfig({ autoStart: e.target.checked })}
                        className="accent-[var(--cos-accent)]"
                      />
                      Start the next phase automatically
                    </label>
                  </div>
                )}
              </div>
            )}

            {state.tab === "stopwatch" && (
              <div>
                <Ring progress={(r.sw % 60_000) / 60_000}>
                  <div className="font-mono-tech text-[10px] uppercase tracking-[0.25em] text-cos-muted">Stopwatch</div>
                  <div className="font-dot text-4xl tabular-nums" data-testid="stopwatch-time">{formatMs(r.sw, true)}</div>
                </Ring>
                <div className="mt-4 flex justify-center gap-2">
                  <button type="button" onClick={swToggle} className={primary}>
                    {sw.running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {sw.running ? "Pause" : r.sw > 0 ? "Resume" : "Start"}
                  </button>
                  <button type="button" onClick={swLap} disabled={!sw.running} className={`${ghost} disabled:opacity-40`} aria-label="Lap">
                    <Flag className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={swReset} className={ghost} aria-label="Reset stopwatch">
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
                {sw.laps.length > 0 && (
                  <ol className="slim-scroll mt-4 max-h-32 space-y-1 overflow-y-auto pr-1 font-mono-tech text-[11px]">
                    {sw.laps.map((lap, i) => (
                      <li key={`${lap}-${i}`} className="flex justify-between rounded-lg border border-cos-fg/10 px-3 py-1 text-cos-muted">
                        <span>LAP {sw.laps.length - i}</span>
                        <span className="tabular-nums text-cos-fg">{formatMs(lap, true)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            {state.tab === "timer" && (
              <div>
                <Ring progress={med.done ? 1 : 1 - r.med / (med.minutes * 60_000)} breathe={med.running}>
                  <div className="font-mono-tech text-[10px] uppercase tracking-[0.25em] text-cos-muted">
                    {med.done ? "Complete" : med.running ? (breathIn ? "Breathe in" : "Breathe out") : "Meditation"}
                  </div>
                  <div className="font-dot text-5xl tabular-nums" data-testid="meditation-time">{formatMs(r.med)}</div>
                </Ring>
                <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                  {MED_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => medSet(m)}
                      className={`rounded-full border px-2.5 py-1 font-mono-tech text-[10px] transition ${
                        med.minutes === m ? "border-cos-accent text-cos-accent" : "border-cos-fg/15 text-cos-muted hover:text-cos-fg"
                      }`}
                    >
                      {m} MIN
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={180}
                    aria-label="Custom minutes"
                    value={med.minutes}
                    onChange={(e) => {
                      const n = Math.round(Number(e.target.value));
                      if (Number.isFinite(n) && n >= 1 && n <= 180) medSet(n);
                    }}
                    className="w-16 rounded-full border border-cos-fg/15 bg-cos-bg/70 px-2 py-1 text-center font-mono-tech text-[10px] text-cos-fg outline-none focus:border-cos-accent"
                  />
                </div>
                <div className="mt-4 flex justify-center gap-2">
                  <button type="button" onClick={medToggle} className={primary}>
                    {med.running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {med.running ? "Pause" : med.done ? "Again" : "Begin"}
                  </button>
                  <button type="button" onClick={() => medSet(med.minutes)} className={ghost} aria-label="Reset meditation timer">
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-3 text-center font-mono-tech text-[10px] text-cos-muted">Silent. No music, no sounds.</p>
              </div>
            )}
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
}
