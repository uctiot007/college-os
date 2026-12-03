"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { BAR_COUNT, setMusicBars } from "@/lib/musicBars";
import { api } from "@/lib/api";
import { FOCUS_TRACKS, FocusAudioEngine } from "@/lib/musicEngine";
import type {
  MusicLibraryResponse,
  MusicTrack,
} from "@/lib/types";

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          height?: string | number;
          width?: string | number;
          videoId?: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayer }) => void;
            onStateChange?: (e: { data: number; target: YTPlayer }) => void;
          };
        }
      ) => YTPlayer;
      PlayerState: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayer {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

export type RepeatMode = "off" | "all" | "one";

interface MusicContextValue {
  // Synth presets mapped as tracks too
  synthTracks: MusicTrack[];
  // Active Queue & Track
  queue: MusicTrack[];
  queueIndex: number;
  currentTrack: MusicTrack | null;
  nowPlayingTitle: string;
  nowPlayingArtist: string;
  nowPlayingThumb: string;
  isSynthMode: boolean;
  isPlaying: boolean;
  hasActiveSession: boolean;
  deckOpen: boolean;
  setDeckOpen: (open: boolean) => void;
  videoMode: boolean;
  setVideoMode: (enabled: boolean) => void;
  /** Music view registers the box where video mode should show the (single) player. */
  setVideoSlot: (el: HTMLElement | null) => void;

  // Transport & DSP
  volume: number;
  muted: boolean;
  playbackRate: number;
  repeatMode: RepeatMode;
  shuffle: boolean;
  automix: boolean;
  currentTime: number;
  duration: number;

  // Actions
  playTrack: (track: MusicTrack, newQueue?: MusicTrack[], openDeck?: boolean) => void;
  playCollection: (tracks: MusicTrack[], startIndex?: number, shuffled?: boolean) => void;
  togglePlay: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekTo: (seconds: number) => void;
  skipBy: (deltaSeconds: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  cycleRepeat: () => void;
  toggleShuffle: () => void;
  toggleAutomix: () => void;
  startRadioFor: (track: MusicTrack) => Promise<void>;
  addToQueue: (track: MusicTrack) => void;

  // Library / SQLite sync
  library: MusicLibraryResponse | null;
  likedIds: Set<string>;
  refreshLibrary: (forceRefresh?: boolean, cachedOnly?: boolean) => Promise<void>;
  toggleLike: (track: MusicTrack) => Promise<void>;
}

const MusicContext = createContext<MusicContextValue | null>(null);

const SYNTH_AS_TRACKS: MusicTrack[] = FOCUS_TRACKS.map((t) => ({
  kind: "synth",
  video_id: null,
  title: t.title,
  artist: t.artist,
  album: t.album,
  duration: t.durationLabel,
  thumbnail: "",
  subtitle: `${t.artist} • ${t.preset.toUpperCase()}`,
  synth_preset: t.preset,
}));

export function MusicProvider({ children }: { children: React.ReactNode }) {
  const engineRef = useRef<FocusAudioEngine | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayer | null>(null);
  const ytReadyRef = useRef(false);
  const pendingVideoRef = useRef<string | null>(null);

  const [queue, setQueue] = useState<MusicTrack[]>(SYNTH_AS_TRACKS);
  const [queueIndex, setQueueIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasActiveSession, setHasActiveSession] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);
  const [videoMode, setVideoMode] = useState(false);
  const [videoSlot, setVideoSlot] = useState<HTMLElement | null>(null);
  const [slotRect, setSlotRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);

  // Keep the one player glued to the video box while it is on screen. The player is never
  // re-created, so switching video mode on or off doesn't restart or double the audio.
  useEffect(() => {
    if (!videoSlot) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the overlay when the box goes away
      setSlotRect(null);
      return;
    }
    let raf = 0;
    let last = "";
    const tick = () => {
      const r = videoSlot.getBoundingClientRect();
      const key = `${r.top}|${r.left}|${r.width}|${r.height}`;
      if (key !== last) {
        last = key;
        setSlotRect({ top: r.top, left: r.left, width: r.width, height: r.height });
      }
      raf = window.requestAnimationFrame(tick);
    };
    tick();
    return () => window.cancelAnimationFrame(raf);
  }, [videoSlot]);

  const [volume, setVolumeState] = useState(0.65);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [shuffle, setShuffle] = useState(false);
  const [automix, setAutomix] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [library, setLibrary] = useState<MusicLibraryResponse | null>(null);

  const currentTrack = queue[queueIndex] || null;
  const isSynthMode = Boolean(currentTrack?.synth_preset && !currentTrack?.video_id);
  const nowPlayingTitle = currentTrack?.title || "Glyph Drift 01";
  const nowPlayingArtist = currentTrack?.artist || "Nothing Audio Lab";
  const nowPlayingThumb = currentTrack?.thumbnail || "";

  const refreshLibrary = useCallback(async (forceRefresh = false, cachedOnly = false) => {
    try {
      const lib = await api.getMusicLibrary(forceRefresh, cachedOnly);
      setLibrary(lib);
    } catch {
      // backend might be temporarily unreachable
    }
  }, []);

  useEffect(() => {
    let active = true;
    engineRef.current = new FocusAudioEngine();
    api
      .getMusicLibrary()
      .then((lib) => {
        if (active) setLibrary(lib);
      })
      .catch(() => {});
    return () => {
      active = false;
      engineRef.current?.stop();
    };
  }, []);

  // Lazy-load YouTube IFrame API once
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.YT?.Player) {
      if (ytContainerRef.current && !ytPlayerRef.current) {
        ytPlayerRef.current = new window.YT.Player(ytContainerRef.current, {
          height: "100%",
          width: "100%",
          playerVars: { autoplay: 0, controls: 0, playsinline: 1, rel: 0 },
          events: {
            onReady: (e) => {
              ytReadyRef.current = true;
              e.target.setVolume(muted ? 0 : Math.round(volume * 100));
              if (pendingVideoRef.current) {
                e.target.loadVideoById(pendingVideoRef.current);
                pendingVideoRef.current = null;
              }
            },
            onStateChange: (e) => {
              if (!window.YT) return;
              if (e.data === window.YT.PlayerState.PLAYING) {
                setIsPlaying(true);
              } else if (e.data === window.YT.PlayerState.PAUSED) {
                setIsPlaying(false);
              } else if (e.data === window.YT.PlayerState.ENDED) {
                window.dispatchEvent(new CustomEvent("music-track-ended"));
              }
            },
          },
        });
      }
      return;
    }

    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existingScript) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(tag);
    }
    window.onYouTubeIframeAPIReady = () => {
      if (!ytContainerRef.current || ytPlayerRef.current || !window.YT) return;
      ytPlayerRef.current = new window.YT.Player(ytContainerRef.current, {
        height: "100%",
        width: "100%",
        playerVars: { autoplay: 0, controls: 0, playsinline: 1, rel: 0 },
        events: {
          onReady: (e) => {
            ytReadyRef.current = true;
            e.target.setVolume(muted ? 0 : Math.round(volume * 100));
            if (pendingVideoRef.current) {
              e.target.loadVideoById(pendingVideoRef.current);
              pendingVideoRef.current = null;
            }
          },
          onStateChange: (e) => {
            if (!window.YT) return;
            if (e.data === window.YT.PlayerState.PLAYING) {
              setIsPlaying(true);
            } else if (e.data === window.YT.PlayerState.PAUSED) {
              setIsPlaying(false);
            } else if (e.data === window.YT.PlayerState.ENDED) {
              window.dispatchEvent(new CustomEvent("music-track-ended"));
            }
          },
        },
      });
    };
  }, [muted, volume]);

  // Visualiser loop: runs only while music plays and writes to its own small store, so the rest
  // of the app doesn't re-render every frame.
  useEffect(() => {
    if (!isPlaying) {
      setMusicBars(null);
      return;
    }
    let rafId = 0;
    const tick = () => {
      if (isSynthMode && engineRef.current) {
        setMusicBars(engineRef.current.getFrequencyBars(BAR_COUNT));
      } else {
        const t = Date.now() / 190;
        setMusicBars(
          Array.from({ length: BAR_COUNT }, (_, i) =>
            Math.max(0.14, Math.min(0.95, 0.45 + 0.38 * Math.sin(t + i * 0.7) * Math.cos(t * 0.4 + i)))
          )
        );
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      setMusicBars(null);
    };
  }, [isPlaying, isSynthMode]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (isPlaying && !isSynthMode && ytPlayerRef.current && ytReadyRef.current) {
        try {
          const cur = ytPlayerRef.current.getCurrentTime() || 0;
          const dur = ytPlayerRef.current.getDuration() || 0;
          setCurrentTime(cur);
          if (dur > 0) setDuration(dur);
        } catch {
          // ignore
        }
      }
    }, 450);
    return () => window.clearInterval(id);
  }, [isPlaying, isSynthMode]);

  const startPlaybackForTrack = useCallback(
    (track: MusicTrack) => {
      setHasActiveSession(true);
      setCurrentTime(0);
      setDuration(0);

      if (track.video_id) {
        engineRef.current?.stop();
        if (ytReadyRef.current && ytPlayerRef.current) {
          ytPlayerRef.current.loadVideoById(track.video_id);
          ytPlayerRef.current.setPlaybackRate(playbackRate);
          ytPlayerRef.current.setVolume(muted ? 0 : Math.round(volume * 100));
        } else {
          pendingVideoRef.current = track.video_id;
        }
        setIsPlaying(true);
        void api
          .logMusicHistory(track, 30)
          // Local history only: never re-download the YouTube account library per track.
          .then(() => refreshLibrary(false, true))
          .catch(() => {});
      } else if (track.synth_preset) {
        try {
          ytPlayerRef.current?.stopVideo();
        } catch {
          // ignore
        }
        engineRef.current?.setVolume(muted ? 0 : volume);
        engineRef.current?.start(track.synth_preset);
        setIsPlaying(true);
      }
    },
    [muted, playbackRate, refreshLibrary, volume]
  );

  const playTrack = useCallback(
    (track: MusicTrack, newQueue?: MusicTrack[], openDeck = true) => {
      if (newQueue && newQueue.length > 0) {
        const idx = newQueue.findIndex(
          (t) =>
            (t.video_id && t.video_id === track.video_id) ||
            (!t.video_id && t.title === track.title)
        );
        setQueue(newQueue);
        setQueueIndex(idx >= 0 ? idx : 0);
      } else {
        setQueue((prev) => {
          const idx = prev.findIndex(
            (t) =>
              (t.video_id && t.video_id === track.video_id) ||
              (!t.video_id && t.title === track.title)
          );
          if (idx >= 0) {
            setQueueIndex(idx);
            return prev;
          }
          const next = [track, ...prev];
          setQueueIndex(0);
          return next;
        });
      }
      if (openDeck) setDeckOpen(true);
      startPlaybackForTrack(track);
    },
    [startPlaybackForTrack]
  );

  const playCollection = useCallback(
    (tracks: MusicTrack[], startIndex = 0, shuffled = false) => {
      if (tracks.length === 0) return;
      const list = shuffled
        ? [...tracks].sort(() => Math.random() - 0.5)
        : tracks;
      const idx = Math.max(0, Math.min(startIndex, list.length - 1));
      setShuffle(shuffled);
      setQueue(list);
      setQueueIndex(idx);
      setDeckOpen(true);
      startPlaybackForTrack(list[idx]);
    },
    [startPlaybackForTrack]
  );

  const togglePlay = useCallback(() => {
    if (!currentTrack) return;
    if (!hasActiveSession) {
      setDeckOpen(true);
      startPlaybackForTrack(currentTrack);
      return;
    }
    if (isSynthMode) {
      if (isPlaying) {
        engineRef.current?.stop();
        setIsPlaying(false);
      } else if (currentTrack.synth_preset) {
        engineRef.current?.start(currentTrack.synth_preset);
        setIsPlaying(true);
      }
    } else if (ytPlayerRef.current && ytReadyRef.current) {
      if (isPlaying) {
        ytPlayerRef.current.pauseVideo();
        setIsPlaying(false);
      } else {
        ytPlayerRef.current.playVideo();
        setIsPlaying(true);
      }
    }
  }, [currentTrack, hasActiveSession, isPlaying, isSynthMode, startPlaybackForTrack]);

  const nextTrack = useCallback(() => {
    if (queue.length === 0) return;
    if (repeatMode === "one" && currentTrack) {
      startPlaybackForTrack(currentTrack);
      return;
    }
    const nextIdx = shuffle
      ? Math.floor(Math.random() * queue.length)
      : queueIndex + 1;

    if (nextIdx >= queue.length) {
      if (repeatMode === "all") {
        setQueueIndex(0);
        startPlaybackForTrack(queue[0]);
      } else if (automix && currentTrack?.video_id) {
        void api.getMusicRadio(currentTrack.video_id).then((res) => {
          const fresh = res.tracks.filter((t) => t.video_id !== currentTrack.video_id);
          if (fresh.length > 0) {
            const merged = [...queue, ...fresh];
            setQueue(merged);
            setQueueIndex(queue.length);
            startPlaybackForTrack(fresh[0]);
          } else {
            setIsPlaying(false);
          }
        }).catch(() => setIsPlaying(false));
      } else {
        setIsPlaying(false);
      }
      return;
    }

    setQueueIndex(nextIdx);
    startPlaybackForTrack(queue[nextIdx]);
  }, [automix, currentTrack, queue, queueIndex, repeatMode, shuffle, startPlaybackForTrack]);

  // Listen for YouTube track ended event
  useEffect(() => {
    const onEnded = () => nextTrack();
    window.addEventListener("music-track-ended", onEnded);
    return () => window.removeEventListener("music-track-ended", onEnded);
  }, [nextTrack]);

  const prevTrack = useCallback(() => {
    if (queue.length === 0) return;
    if (!isSynthMode && currentTime > 3 && ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(0, true);
      setCurrentTime(0);
      return;
    }
    const prevIdx = (queueIndex - 1 + queue.length) % queue.length;
    setQueueIndex(prevIdx);
    startPlaybackForTrack(queue[prevIdx]);
  }, [currentTime, isSynthMode, queue, queueIndex, startPlaybackForTrack]);

  const seekTo = useCallback((seconds: number) => {
    setCurrentTime(seconds);
    if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(seconds, true);
    }
  }, []);

  const skipBy = useCallback(
    (deltaSeconds: number) => {
      const target = Math.max(0, Math.min(duration || 9999, currentTime + deltaSeconds));
      seekTo(target);
    },
    [currentTime, duration, seekTo]
  );

  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setVolumeState(clamped);
    setMuted(clamped === 0);
    engineRef.current?.setVolume(clamped);
    if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.setVolume(Math.round(clamped * 100));
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const nextMuted = !prev;
      const eff = nextMuted ? 0 : volume;
      engineRef.current?.setVolume(eff);
      if (ytPlayerRef.current && ytReadyRef.current) {
        ytPlayerRef.current.setVolume(Math.round(eff * 100));
      }
      return nextMuted;
    });
  }, [volume]);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.setPlaybackRate(rate);
    }
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((prev) => (prev === "off" ? "all" : prev === "all" ? "one" : "off"));
  }, []);

  const toggleShuffle = useCallback(() => setShuffle((p) => !p), []);
  const toggleAutomix = useCallback(() => setAutomix((p) => !p), []);

  const startRadioFor = useCallback(
    async (track: MusicTrack) => {
      if (!track.video_id) {
        playTrack(track, SYNTH_AS_TRACKS, true);
        return;
      }
      const res = await api.getMusicRadio(track.video_id).catch(() => ({ tracks: [] as MusicTrack[] }));
      const list = res.tracks.length > 0 ? res.tracks : [track];
      playCollection(list, 0, false);
    },
    [playCollection, playTrack]
  );

  const addToQueue = useCallback((track: MusicTrack) => {
    setQueue((prev) => [...prev, track]);
  }, []);

  const likedIds = useMemo(
    () =>
      new Set(
        [...(library?.likes || []), ...(library?.yt_likes || [])]
          .map((l) => l.video_id || "")
          .filter(Boolean)
      ),
    [library]
  );

  const toggleLike = useCallback(
    async (track: MusicTrack) => {
      await api.toggleMusicLike(track).catch(() => undefined);
      await refreshLibrary();
    },
    [refreshLibrary]
  );

  return (
    <MusicContext.Provider
      value={{
        synthTracks: SYNTH_AS_TRACKS,
        queue,
        queueIndex,
        currentTrack,
        nowPlayingTitle,
        nowPlayingArtist,
        nowPlayingThumb,
        isSynthMode,
        isPlaying,
        hasActiveSession,
        deckOpen,
        setDeckOpen,
        videoMode,
        setVideoMode,
        setVideoSlot,
        volume,
        muted,
        playbackRate,
        repeatMode,
        shuffle,
        automix,
        currentTime,
        duration,
        playTrack,
        playCollection,
        togglePlay,
        nextTrack,
        prevTrack,
        seekTo,
        skipBy,
        setVolume,
        toggleMute,
        setPlaybackRate,
        cycleRepeat,
        toggleShuffle,
        toggleAutomix,
        startRadioFor,
        addToQueue,
        library,
        likedIds,
        refreshLibrary,
        toggleLike,
      }}
    >
      {children}
      {/* One YouTube player for the whole app: hidden for audio, shown in the music view's video box in video mode. */}
      <div
        data-testid="yt-player-host"
        aria-hidden={!(videoMode && slotRect && hasActiveSession && !isSynthMode)}
        className={
          videoMode && slotRect && hasActiveSession && !isSynthMode
            ? "fixed z-30 overflow-hidden rounded-2xl bg-black"
            : "pointer-events-none fixed bottom-0 right-0 h-px w-px overflow-hidden opacity-0"
        }
        style={
          videoMode && slotRect && hasActiveSession && !isSynthMode
            ? { top: slotRect.top, left: slotRect.left, width: slotRect.width, height: slotRect.height }
            : undefined
        }
      >
        <div ref={ytContainerRef} className="h-full w-full" />
      </div>
    </MusicContext.Provider>
  );
}

export function useMusic() {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error("useMusic must be used inside MusicProvider");
  return ctx;
}
