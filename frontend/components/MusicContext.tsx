"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { FOCUS_TRACKS, FocusAudioEngine, FocusTrack } from "@/lib/musicEngine";

interface MusicContextValue {
  tracks: FocusTrack[];
  currentTrack: FocusTrack;
  isPlaying: boolean;
  volume: number;
  embedYoutube: boolean;
  bars: number[];
  selectTrack: (trackId: string, autoplay?: boolean) => void;
  togglePlay: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  setVolume: (v: number) => void;
  setEmbedYoutube: (enabled: boolean) => void;
}

const MusicContext = createContext<MusicContextValue | null>(null);

export function MusicProvider({ children }: { children: React.ReactNode }) {
  const engineRef = useRef<FocusAudioEngine | null>(null);
  const [trackIndex, setTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolumeState] = useState(0.55);
  const [embedYoutube, setEmbedYoutubeState] = useState(false);
  const [bars, setBars] = useState<number[]>(Array.from({ length: 16 }, () => 0.12));

  const currentTrack = FOCUS_TRACKS[trackIndex] || FOCUS_TRACKS[0];

  useEffect(() => {
    engineRef.current = new FocusAudioEngine();
    return () => {
      engineRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      if (engineRef.current && isPlaying && !embedYoutube) {
        setBars(engineRef.current.getFrequencyBars(16));
      } else if (isPlaying && embedYoutube) {
        // Gentle reactive simulation when YouTube iframe owns audio
        const t = Date.now() / 220;
        setBars(
          Array.from({ length: 16 }, (_, i) =>
            Math.max(0.15, Math.min(0.95, 0.45 + 0.38 * Math.sin(t + i * 0.65)))
          )
        );
      } else {
        setBars(Array.from({ length: 16 }, () => 0.1));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, embedYoutube]);

  const togglePlay = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (isPlaying) {
      engine.stop();
      setIsPlaying(false);
    } else {
      if (!embedYoutube) {
        engine.start(currentTrack.preset);
      }
      setIsPlaying(true);
    }
  }, [isPlaying, embedYoutube, currentTrack.preset]);

  const selectTrack = useCallback(
    (trackId: string, autoplay = true) => {
      const idx = FOCUS_TRACKS.findIndex((t) => t.id === trackId);
      if (idx === -1) return;
      setTrackIndex(idx);
      const track = FOCUS_TRACKS[idx];
      if (autoplay && !embedYoutube) {
        engineRef.current?.start(track.preset);
        setIsPlaying(true);
      } else if (!autoplay) {
        engineRef.current?.stop();
        setIsPlaying(false);
      }
    },
    [embedYoutube]
  );

  const nextTrack = useCallback(() => {
    const nextIdx = (trackIndex + 1) % FOCUS_TRACKS.length;
    setTrackIndex(nextIdx);
    if (isPlaying && !embedYoutube) {
      engineRef.current?.start(FOCUS_TRACKS[nextIdx].preset);
    }
  }, [trackIndex, isPlaying, embedYoutube]);

  const prevTrack = useCallback(() => {
    const prevIdx = (trackIndex - 1 + FOCUS_TRACKS.length) % FOCUS_TRACKS.length;
    setTrackIndex(prevIdx);
    if (isPlaying && !embedYoutube) {
      engineRef.current?.start(FOCUS_TRACKS[prevIdx].preset);
    }
  }, [trackIndex, isPlaying, embedYoutube]);

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    engineRef.current?.setVolume(v);
  }, []);

  const setEmbedYoutube = useCallback((enabled: boolean) => {
    setEmbedYoutubeState(enabled);
    if (enabled) {
      engineRef.current?.stop();
      setIsPlaying(false);
    }
  }, []);

  return (
    <MusicContext.Provider
      value={{
        tracks: FOCUS_TRACKS,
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
      }}
    >
      {children}
    </MusicContext.Provider>
  );
}

export function useMusic() {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error("useMusic must be used inside MusicProvider");
  return ctx;
}
