"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { MusicLyricsResponse } from "@/lib/types";

interface LyricsPreviewProps {
  lyrics: MusicLyricsResponse | null;
  loading: boolean;
  activeIndex: number;
  upcoming: number;
  onOpenFull?: () => void;
}

/** The current synced lyric line plus the next 1-3, shown under the rotating disc. */
export function LyricsPreview({ lyrics, loading, activeIndex, upcoming, onOpenFull }: LyricsPreviewProps) {
  const lines = lyrics?.synced ?? [];

  let body: React.ReactNode;
  if (loading) {
    body = <p className="font-mono-tech text-[10px] tracking-widest text-cos-muted">FINDING LYRICS…</p>;
  } else if (!lines.length) {
    body = (
      <p className="font-mono-tech text-[10px] tracking-widest text-cos-muted/70">
        {lyrics?.plain ? "NO SYNCED LYRICS · PLAIN TEXT IN LYRICS TAB" : "NO LYRICS FOR THIS TRACK"}
      </p>
    );
  } else {
    // Before the first line starts, preview the opening lines.
    const start = Math.max(0, activeIndex);
    const visible = lines.slice(start, start + 1 + upcoming);
    body = (
      <div className="flex flex-col items-center gap-1" aria-live="polite">
        <AnimatePresence initial={false} mode="popLayout">
          {visible.map((line, i) => {
            const isCurrent = i === 0 && activeIndex >= 0;
            return (
              <motion.p
                key={`${start + i}-${line.time_ms}`}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: isCurrent ? 1 : Math.max(0.25, 0.6 - i * 0.15), y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.35 }}
                className={`cos-lyric-line max-w-full truncate text-center ${
                  isCurrent ? "text-sm sm:text-base font-semibold text-cos-fg" : "text-xs text-cos-muted"
                }`}
                data-testid={isCurrent ? "lyric-current" : "lyric-upcoming"}
              >
                {line.text}
              </motion.p>
            );
          })}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpenFull}
      className="mt-4 w-full max-w-md rounded-2xl px-4 py-2 text-center transition hover:bg-cos-fg/5"
      aria-label="Lyrics preview. Click to open full lyrics."
      data-testid="lyrics-preview"
    >
      {body}
    </button>
  );
}
