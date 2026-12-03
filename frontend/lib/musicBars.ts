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

let current: number[] = IDLE;
const listeners = new Set<() => void>();

export function setMusicBars(next: number[] | null): void {
  const value = next ?? IDLE;
  if (value === current) return;
  current = value;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => current;
const getServerSnapshot = () => IDLE;

export function useMusicBars(): number[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
