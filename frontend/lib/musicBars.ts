import { useSyncExternalStore } from "react";

/**
 * Audio visualiser levels, kept outside React context on purpose.
 *
 * They change on every animation frame while music plays. Held in the music context, each change
 * re-rendered the whole app (including the overview around the constellation) 60 times a second,
 * even with nothing playing. Only the two small visualisers subscribe here now.
 */
export const BAR_COUNT = 16;
const IDLE: number[] = Array.from({ length: BAR_COUNT }, () => 0.1);

export type BarsMode = "idle" | "playing" | "loading";
interface BarsSnapshot {
  bars: number[];
  mode: BarsMode;
}
const IDLE_SNAPSHOT: BarsSnapshot = { bars: IDLE, mode: "idle" };
let current: BarsSnapshot = IDLE_SNAPSHOT;
const listeners = new Set<() => void>();

export function setMusicBars(next: number[] | null, mode: Exclude<BarsMode, "idle"> = "playing"): void {
  const value = next ? { bars: next, mode } : IDLE_SNAPSHOT;
  if (value === current) return;
  current = value;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => current;
const getServerSnapshot = () => IDLE_SNAPSHOT;

/** Current levels and whether they show real playback, the loading wave, or rest. */
export function useMusicBars(): BarsSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
