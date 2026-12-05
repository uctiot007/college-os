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
import { DirectAudioPlayer } from "@/lib/directAudio";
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
            onError?: (e: { data: number; target: YTPlayer }) => void;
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
export type PlaybackState = "idle" | "loading" | "playing" | "paused" | "error";

// YouTube IFrame API error codes, in words.
function youtubeErrorText(code: number): string {
  if (code === 2) return "YouTube rejected the video id.";
  if (code === 5) return "This video can't play in the embedded player.";
  if (code === 100) return "This video was removed or is private.";
  if (code === 101 || code === 150) return "The uploader doesn't allow this video to play outside YouTube.";
  if (code === 153) return "YouTube refused the player setup (missing referrer).";
  return `YouTube couldn't play this video (error ${code}).`;
}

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
  /** The user wants music playing (drives play/pause buttons). */
  isPlaying: boolean;
  /** What the player is really doing. "loading" until YouTube reports actual playback. */
  playbackState: PlaybackState;
  /** Why the last track couldn't play, in plain words; null when fine. */
  playbackError: string | null;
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
  // The real YouTube embed, plus a direct-audio player for songs whose uploader blocks embedding
  // (YouTube errors 101/150). ytPlayerRef points at a small facade that drives whichever is active.
  const embedPlayerRef = useRef<YTPlayer | null>(null);
  const directRef = useRef<DirectAudioPlayer | null>(null);
  const directActiveRef = useRef(false);
  // Why the direct stream failed, if it did; shown if the YouTube player can't play it either.
  const directFailureRef = useRef<string | null>(null);
  const currentVideoIdRef = useRef<string | null>(null);
  const audioSettingsRef = useRef({ volume: 65, rate: 1 });
  const videoModeRef = useRef(false);
  const pendingVideoRef = useRef<string | null>(null);
  const getDirect = () => {
    if (!directRef.current) {
      directRef.current = new DirectAudioPlayer(
        (code) => window.dispatchEvent(new CustomEvent("music-yt-state", { detail: code })),
        (message) => window.dispatchEvent(new CustomEvent("music-direct-error", { detail: message }))
      );
    }
    return directRef.current;
  };
  const [playerFacade] = useState<YTPlayer>(() => ({
    // Every song streams directly first (like Noir); YouTube's player is the backup.
    loadVideoById: (videoId: string, startSeconds?: number) => {
      currentVideoIdRef.current = videoId;
      directFailureRef.current = null;
      pendingVideoRef.current = null;
      if (videoModeRef.current && ytReadyRef.current && embedPlayerRef.current) {
        // "YT VIDEO" is showing: the video player plays the song so there's a picture.
        directRef.current?.stop();
        directActiveRef.current = false;
        embedPlayerRef.current.loadVideoById(videoId, startSeconds);
        embedPlayerRef.current.setVolume(audioSettingsRef.current.volume);
        return;
      }
      directActiveRef.current = true;
      try {
        embedPlayerRef.current?.stopVideo();
      } catch {
        // ignore
      }
      void getDirect().load(videoId, audioSettingsRef.current.volume, audioSettingsRef.current.rate, startSeconds);
    },
    playVideo: () => (directActiveRef.current ? directRef.current?.play() : embedPlayerRef.current?.playVideo()),
    pauseVideo: () => (directActiveRef.current ? directRef.current?.pause() : embedPlayerRef.current?.pauseVideo()),
    stopVideo: () => {
      directRef.current?.stop();
      directActiveRef.current = false;
      embedPlayerRef.current?.stopVideo();
    },
    seekTo: (seconds: number, allowSeekAhead?: boolean) =>
      directActiveRef.current ? directRef.current?.seekTo(seconds) : embedPlayerRef.current?.seekTo(seconds, allowSeekAhead),
    setVolume: (v: number) => {
      directRef.current?.setVolume(v);
      embedPlayerRef.current?.setVolume(v);
    },
    setPlaybackRate: (rate: number) => {
      directRef.current?.setPlaybackRate(rate);
      embedPlayerRef.current?.setPlaybackRate(rate);
    },
    getCurrentTime: () =>
      (directActiveRef.current ? directRef.current?.getCurrentTime() : embedPlayerRef.current?.getCurrentTime()) || 0,
    getDuration: () =>
      (directActiveRef.current ? directRef.current?.getDuration() : embedPlayerRef.current?.getDuration()) || 0,
    destroy: () => {
      directRef.current?.stop();
      embedPlayerRef.current?.destroy();
    },
  }));
  useEffect(() => {
    // Controls drive the facade, which works before (or without) the YouTube player.
    ytPlayerRef.current = playerFacade;
  }, [playerFacade]);

  const [queue, setQueue] = useState<MusicTrack[]>(SYNTH_AS_TRACKS);
  const [queueIndex, setQueueIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackState, setPlaybackState] = useState<PlaybackState>("idle");
  const [playbackError, setPlaybackError] = useState<string | null>(null);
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
  useEffect(() => {
    audioSettingsRef.current = { volume: muted ? 0 : Math.round(volume * 100), rate: playbackRate };
  }, [muted, volume, playbackRate]);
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
      if (ytContainerRef.current && !embedPlayerRef.current) {
        embedPlayerRef.current = new window.YT.Player(ytContainerRef.current, {
          height: "100%",
          width: "100%",
          playerVars: {
            autoplay: 0,
            controls: 0,
            playsinline: 1,
            rel: 0,
            // YouTube refuses embeds that don't say where they run (error 153).
            origin: window.location.origin,
            widget_referrer: window.location.origin,
          },
          events: {
            onReady: (e) => {
              ytPlayerRef.current = playerFacade;
              ytReadyRef.current = true;
              e.target.setVolume(muted ? 0 : Math.round(volume * 100));
              if (pendingVideoRef.current) {
                e.target.loadVideoById(pendingVideoRef.current);
                pendingVideoRef.current = null;
              }
            },
            onStateChange: (e) => {
              // While the direct stream is playing, the idle YouTube player has no say.
              if (!window.YT || directActiveRef.current) return;
              window.dispatchEvent(new CustomEvent("music-yt-state", { detail: e.data }));
            },
            onError: (e) => {
              if (directActiveRef.current) return;
              window.dispatchEvent(new CustomEvent("music-yt-error", { detail: e.data }));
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
      if (!ytContainerRef.current || embedPlayerRef.current || !window.YT) return;
      embedPlayerRef.current = new window.YT.Player(ytContainerRef.current, {
        height: "100%",
        width: "100%",
        playerVars: {
            autoplay: 0,
            controls: 0,
            playsinline: 1,
            rel: 0,
            // YouTube refuses embeds that don't say where they run (error 153).
            origin: window.location.origin,
            widget_referrer: window.location.origin,
          },
        events: {
          onReady: (e) => {
            ytPlayerRef.current = playerFacade;
              ytReadyRef.current = true;
            e.target.setVolume(muted ? 0 : Math.round(volume * 100));
            if (pendingVideoRef.current) {
              e.target.loadVideoById(pendingVideoRef.current);
              pendingVideoRef.current = null;
            }
          },
          onStateChange: (e) => {
            if (!window.YT || directActiveRef.current) return;
            window.dispatchEvent(new CustomEvent("music-yt-state", { detail: e.data }));
          },
          onError: (e) => {
            if (directActiveRef.current) return;
            window.dispatchEvent(new CustomEvent("music-yt-error", { detail: e.data }));
          },
        },
      });
    };
  }, [muted, volume, playerFacade]);

  // Switching between AUDIO DECK and YT VIDEO mid-song hands the song over at the same spot.
  useEffect(() => {
    videoModeRef.current = videoMode;
    const id = currentVideoIdRef.current;
    if (!id || !hasActiveSession || isSynthMode) return;
    const wantsEmbed = videoMode && ytReadyRef.current && !!embedPlayerRef.current;
    if (wantsEmbed === !directActiveRef.current) return;
    const at = playerFacade.getCurrentTime();
    if (wantsEmbed || directFailureRef.current === null) playerFacade.loadVideoById(id, at);
    // Only on a mode switch; not when the song or session changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoMode]);

  // Once a song is playing, resolve the next few in the background so Next starts at once.
  useEffect(() => {
    if (playbackState !== "playing") return;
    const upcoming = queue
      .slice(queueIndex + 1, queueIndex + 3)
      .map((t) => t.video_id)
      .filter((v): v is string => !!v);
    if (upcoming.length) void api.prefetchMusicStreams(upcoming).catch(() => {});
  }, [playbackState, queue, queueIndex]);

  // Start resolving a song as soon as the pointer rests on it (or it gets keyboard focus),
  // so by the click its audio is usually ready. Each song is asked for once a minute at most.
  useEffect(() => {
    const asked = new Map<string, number>();
    let timer = 0;
    let batch: string[] = [];
    const flush = () => {
      timer = 0;
      const ids = batch.splice(0, 3);
      if (ids.length) void api.prefetchMusicStreams(ids).catch(() => {});
    };
    const onHover = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.("[data-prefetch-id]");
      const id = el?.getAttribute("data-prefetch-id");
      if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return;
      const now = Date.now();
      if ((asked.get(id) || 0) > now - 60_000) return;
      asked.set(id, now);
      batch = [id, ...batch.filter((b) => b !== id)];
      if (!timer) timer = window.setTimeout(flush, 120);
    };
    document.addEventListener("pointerover", onHover, { passive: true });
    document.addEventListener("focusin", onHover);
    return () => {
      document.removeEventListener("pointerover", onHover);
      document.removeEventListener("focusin", onHover);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  // Visualiser loop: moves only while music is really playing, shows a travelling "loading" wave
  // while a track is starting, and is still otherwise. It writes to its own small store so the
  // rest of the app doesn't re-render every frame.
  useEffect(() => {
    if (playbackState !== "playing" && playbackState !== "loading") {
      setMusicBars(null);
      return;
    }
    let rafId = 0;
    const tick = () => {
      if (playbackState === "loading") {
        const t = performance.now() / 1000;
        const head = ((t * 0.9) % 1) * (BAR_COUNT + 6) - 3; // a soft pulse sweeping left to right
        setMusicBars(
          Array.from({ length: BAR_COUNT }, (_, i) => 0.12 + 0.5 * Math.exp(-((i - head) ** 2) / 3.2)),
          "loading"
        );
      } else if (isSynthMode && engineRef.current) {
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
  }, [playbackState, isSynthMode]);

  // YouTube player events -> real playback state.
  useEffect(() => {
    const onState = (e: Event) => {
      const code = (e as CustomEvent<number>).detail;
      if (code === 1) {
        setPlaybackState("playing");
        setIsPlaying(true);
        setPlaybackError(null);
      } else if (code === 3) {
        setPlaybackState((s) => (s === "paused" ? s : "loading"));
      } else if (code === 2) {
        setPlaybackState("paused");
        setIsPlaying(false);
      } else if (code === 0) {
        setPlaybackState("idle");
        window.dispatchEvent(new CustomEvent("music-track-ended"));
      }
    };
    const onError = (e: Event) => {
      const code = (e as CustomEvent<number>).detail;
      setPlaybackError(directFailureRef.current || youtubeErrorText(code));
      setPlaybackState("error");
      setIsPlaying(false);
    };
    window.addEventListener("music-yt-state", onState);
    window.addEventListener("music-yt-error", onError);
    const onDirectError = (e: Event) => {
      const message = (e as CustomEvent<string>).detail;
      const videoId = currentVideoIdRef.current;
      if (videoId && directActiveRef.current && directFailureRef.current === null) {
        // The direct stream failed: try YouTube's own player before giving up.
        directFailureRef.current = message;
        directActiveRef.current = false;
        directRef.current?.stop();
        if (ytReadyRef.current && embedPlayerRef.current) {
          embedPlayerRef.current.loadVideoById(videoId);
          embedPlayerRef.current.setVolume(audioSettingsRef.current.volume);
        } else {
          pendingVideoRef.current = videoId;
        }
        return;
      }
      setPlaybackError(message);
      setPlaybackState("error");
      setIsPlaying(false);
    };
    window.addEventListener("music-direct-error", onDirectError);
    return () => {
      window.removeEventListener("music-direct-error", onDirectError);
      window.removeEventListener("music-yt-state", onState);
      window.removeEventListener("music-yt-error", onError);
    };
  }, []);

  // A track that never starts is reported instead of spinning forever.
  useEffect(() => {
    if (playbackState !== "loading") return;
    const t = window.setTimeout(() => {
      setPlaybackError(
        ytReadyRef.current
          ? "This track didn't start. Check your internet connection or try another track."
          : "The YouTube player couldn't load. Check your internet connection, or turn Shield off in Settings and try again."
      );
      setPlaybackState("error");
      setIsPlaying(false);
    }, 30000);
    return () => window.clearTimeout(t);
  }, [playbackState]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (isPlaying && !isSynthMode && ytPlayerRef.current) {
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
        audioSettingsRef.current = { volume: muted ? 0 : Math.round(volume * 100), rate: playbackRate };
        playerFacade.loadVideoById(track.video_id);
        setIsPlaying(true);
        // Not "playing" until YouTube says so: until then the deck shows the loading wave.
        setPlaybackState("loading");
        setPlaybackError(null);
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
        setPlaybackState("playing");
        setPlaybackError(null);
      }
    },
    [muted, playbackRate, playerFacade, refreshLibrary, volume]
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
    if (playbackState === "error" && !isSynthMode) {
      // After a failure, Play retries the song from the start instead of poking a dead player.
      startPlaybackForTrack(currentTrack);
      return;
    }
    if (isSynthMode) {
      if (isPlaying) {
        engineRef.current?.stop();
        setIsPlaying(false);
        setPlaybackState("paused");
      } else if (currentTrack.synth_preset) {
        engineRef.current?.start(currentTrack.synth_preset);
        setIsPlaying(true);
        setPlaybackState("playing");
      }
    } else if (ytPlayerRef.current) {
      if (isPlaying) {
        ytPlayerRef.current.pauseVideo();
        setIsPlaying(false);
        setPlaybackState("paused");
      } else {
        ytPlayerRef.current.playVideo();
        setIsPlaying(true);
        setPlaybackState("loading");
        setPlaybackError(null);
      }
    } else if (!isPlaying) {
      // Player still starting up: queue the track and show the loading wave.
      startPlaybackForTrack(currentTrack);
    } else {
      setIsPlaying(false);
      setPlaybackState("paused");
    }
  }, [currentTrack, hasActiveSession, isPlaying, isSynthMode, playbackState, startPlaybackForTrack]);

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
    if (!isSynthMode && currentTime > 3 && ytPlayerRef.current) {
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
    if (ytPlayerRef.current) {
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
    if (ytPlayerRef.current) {
      ytPlayerRef.current.setVolume(Math.round(clamped * 100));
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const nextMuted = !prev;
      const eff = nextMuted ? 0 : volume;
      engineRef.current?.setVolume(eff);
      if (ytPlayerRef.current) {
        ytPlayerRef.current.setVolume(Math.round(eff * 100));
      }
      return nextMuted;
    });
  }, [volume]);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    if (ytPlayerRef.current) {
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
        playbackState,
        playbackError,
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
            : // Hidden but full-size: YouTube won't play in a player smaller than 200x200, which
              // is why audio stopped once the player was shrunk to a 1px box.
              "pointer-events-none fixed bottom-0 left-0 -z-10 h-[240px] w-[320px] overflow-hidden opacity-0"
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
