"use client";

import React from "react";
import {
  Disc3,
  ExternalLink,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Volume2,
  PlayCircle,
} from "lucide-react";
import { useMusic } from "@/components/MusicContext";

export function MusicView() {
  const {
    tracks,
    currentTrack,
    isPlaying,
    volume,
    embedYoutube,
    bars,
    selectTrack,
    togglePlay,
    nextTrack,
    prevTrack,
    setVolume,
    setEmbedYoutube,
  } = useMusic();

  return (
    <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Limusic Ambient Deck + Dot-Matrix Visualizer */}
      <section
        className="dot-matrix-surface relative flex flex-col justify-between overflow-hidden rounded-2xl p-6 lg:col-span-7"
        style={{
          boxShadow: `inset 0 0 110px ${currentTrack.accentHex}18`,
        }}
      >
        {/* Artwork-adaptive ambient top-left glow */}
        <div
          className="pointer-events-none absolute -left-20 -top-20 h-72 w-72 rounded-full blur-3xl transition-colors duration-700"
          style={{ backgroundColor: `${currentTrack.accentHex}26` }}
        />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-[#D71921]" />
            <span className="font-mono-tech text-[11px] uppercase tracking-widest text-white">
              LIMUSIC // FOCUS AUDIO DECK
            </span>
          </div>

          <div className="flex rounded-full border border-white/15 bg-black/60 p-0.5 font-mono-tech text-[11px]">
            <button
              type="button"
              onClick={() => setEmbedYoutube(false)}
              className={`rounded-full px-3 py-1 transition ${
                !embedYoutube
                  ? "bg-white text-black font-semibold"
                  : "text-[#8E8E93] hover:text-white"
              }`}
            >
              SYNTH ENGINE
            </button>
            <button
              type="button"
              onClick={() => setEmbedYoutube(true)}
              className={`flex items-center gap-1 rounded-full px-3 py-1 transition ${
                embedYoutube
                  ? "bg-[#D71921] text-white font-semibold"
                  : "text-[#8E8E93] hover:text-white"
              }`}
            >
              <PlayCircle className="h-3 w-3" /> YT STREAM
            </button>
          </div>
        </div>

        {/* Center Disc / Visualizer or YouTube Stream */}
        <div className="relative z-10 my-6 flex flex-1 flex-col items-center justify-center">
          {embedYoutube && currentTrack.youtubeEmbedId ? (
            <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-black aspect-video">
              <iframe
                className="h-full w-full"
                src={`https://www.youtube-nocookie.com/embed/${currentTrack.youtubeEmbedId}?rel=0`}
                title={currentTrack.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : (
            <div className="flex w-full max-w-lg flex-col items-center">
              {/* Concentric Disc */}
              <div
                className={`relative flex h-36 w-36 items-center justify-center rounded-full border border-white/20 bg-black/70 transition-transform ${
                  isPlaying ? "animate-[spin_10s_linear_infinite]" : ""
                }`}
                style={{
                  boxShadow: isPlaying
                    ? `0 0 45px ${currentTrack.accentHex}35`
                    : "none",
                }}
              >
                <div className="absolute inset-4 rounded-full border border-white/10" />
                <div className="absolute inset-8 rounded-full border border-dashed border-white/20" />
                <Disc3 className="h-8 w-8 text-white/90" />
                <span
                  className="absolute right-4 top-5 h-2 w-2 rounded-full"
                  style={{ backgroundColor: currentTrack.accentHex }}
                />
              </div>

              {/* 16-column Dot-Matrix Audio Visualizer */}
              <div
                aria-label="Dot Matrix Audio Visualizer"
                className="mt-7 flex h-24 w-full items-end justify-center gap-2 rounded-2xl border border-white/10 bg-black/50 px-5 py-3"
              >
                {bars.map((val, colIdx) => {
                  const activeDots = Math.max(1, Math.round(val * 8));
                  return (
                    <div key={colIdx} className="flex flex-col-reverse gap-1">
                      {Array.from({ length: 8 }).map((_, rowIdx) => {
                        const lit = rowIdx < activeDots;
                        const isPeak = rowIdx >= 6 && lit;
                        return (
                          <span
                            key={rowIdx}
                            className={`h-1.5 w-1.5 rounded-full transition-opacity duration-75 ${
                              isPeak
                                ? "bg-[#D71921]"
                                : lit
                                ? "bg-white"
                                : "bg-white/10"
                            }`}
                          />
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-5 text-center">
            <h2 className="font-dot text-2xl tracking-wider text-white">
              {currentTrack.title.toUpperCase()}
            </h2>
            <p className="mt-1 font-mono-tech text-xs text-[#8E8E93]">
              {currentTrack.artist} • {currentTrack.album}
              {currentTrack.bpm > 0 ? ` • ${currentTrack.bpm} BPM` : ""}
            </p>
          </div>
        </div>

        {/* Transport Controls */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous track"
              className="rounded-full border border-white/15 bg-black/60 p-2.5 text-white/80 transition hover:border-white/40 hover:text-white"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              disabled={embedYoutube}
              aria-label={isPlaying ? "Pause" : "Play"}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black transition hover:scale-105 active:scale-95 disabled:opacity-40"
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={nextTrack}
              aria-label="Next track"
              className="rounded-full border border-white/15 bg-black/60 p-2.5 text-white/80 transition hover:border-white/40 hover:text-white"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <Volume2 className="h-4 w-4 text-[#8E8E93]" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="h-1 w-28 accent-white cursor-pointer"
            />
          </div>

          <a
            href={currentTrack.youtubeUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 font-mono-tech text-[11px] text-white transition hover:border-white/35"
          >
            YOUTUBE MUSIC <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </section>

      {/* Right: Track & Study Radio Queue */}
      <aside className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-4 lg:col-span-5">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <div className="font-mono-tech text-[10px] uppercase tracking-widest text-[#8E8E93]">
              AMBIENT STUDY RADIO PRESETS
            </div>
            <h3 className="font-dot text-lg text-white">FOCUS QUEUE</h3>
          </div>
          <span className="font-mono-tech text-[11px] text-[#8E8E93]">
            {tracks.length} CHANNELS
          </span>
        </div>

        <div className="mt-3 flex-1 space-y-2 overflow-y-auto slim-scroll pr-1">
          {tracks.map((track, idx) => {
            const active = track.id === currentTrack.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => selectTrack(track.id, !embedYoutube)}
                className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition ${
                  active
                    ? "border-white bg-white/10"
                    : "border-white/10 bg-black/40 hover:border-white/30"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 font-mono-tech text-xs"
                    style={{
                      backgroundColor: active ? `${track.accentHex}30` : "rgba(0,0,0,0.5)",
                      color: active ? "#FFFFFF" : "#8E8E93",
                    }}
                  >
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-white">{track.title}</div>
                    <div className="truncate font-mono-tech text-[11px] text-[#8E8E93]">
                      {track.artist} • {track.preset.toUpperCase()}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {active && isPlaying && (
                    <span className="h-2 w-2 rounded-full bg-[#D71921] animate-pulse" />
                  )}
                  <span className="font-mono-tech text-[10px] text-[#8E8E93]">
                    {track.durationLabel}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
