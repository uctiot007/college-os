"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  Check,
  Disc3,
  ExternalLink,
  Heart,
  History,
  Home,
  Infinity as InfinityIcon,
  Library,
  Link2,
  ListMusic,
  ListPlus,
  LogOut,
  Mic2,
  Pause,
  Pin,
  Play,
  PlayCircle,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  MusicCollectionResponse,
  MusicHomeResponse,
  MusicLyricsResponse,
  MusicPlaylist,
  MusicSearchResponse,
  MusicTrack,
} from "@/lib/types";
import { useMusic } from "@/components/MusicContext";

type BrowseTab = "home" | "search" | "library" | "stats" | "collection" | "local_playlist";

function formatTime(secs: number): string {
  if (!secs || !Number.isFinite(secs)) return "0:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function MusicView() {
  const {
    synthTracks,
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
    volume,
    muted,
    playbackRate,
    repeatMode,
    shuffle,
    automix,
    currentTime,
    duration,
    bars,
    playTrack,
    playCollection,
    togglePlay,
    nextTrack,
    prevTrack,
    seekTo,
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
  } = useMusic();

  const [tab, setTab] = useState<BrowseTab>("home");
  const [homeData, setHomeData] = useState<MusicHomeResponse | null>(null);
  const [selectedChip, setSelectedChip] = useState<string | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchFilter, setSearchFilter] = useState<string>("all");
  const [searchResults, setSearchResults] = useState<MusicSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);

  const [collection, setCollection] = useState<MusicCollectionResponse | null>(null);
  const [collectionLoading, setCollectionLoading] = useState(false);
  const [selectedLocalPlaylist, setSelectedLocalPlaylist] = useState<MusicPlaylist | null>(null);

  const [librarySubTab, setLibrarySubTab] = useState<"likes" | "playlists" | "history">("likes");
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [showNewPlaylist, setShowNewPlaylist] = useState(false);
  const [addTargetTrack, setAddTargetTrack] = useState<MusicTrack | null>(null);
  const [ytAuthPending, setYtAuthPending] = useState(false);

  // Poll YouTube Google auth status while sign-in is in progress
  useEffect(() => {
    if (!ytAuthPending && !library?.yt_auth?.auth_in_progress) return;
    const poller = window.setInterval(async () => {
      try {
        const st = await api.getMusicAuthStatus();
        if (st.connected || !st.auth_in_progress) {
          setYtAuthPending(false);
          await refreshLibrary();
        }
      } catch {
        // ignore transient poll error
      }
    }, 1800);
    return () => window.clearInterval(poller);
  }, [ytAuthPending, library?.yt_auth?.auth_in_progress, refreshLibrary]);

  const handleConnectYouTube = async () => {
    setYtAuthPending(true);
    try {
      const res = await api.loginMusicGoogle();
      if (res.connected) {
        setYtAuthPending(false);
        await refreshLibrary();
      }
    } catch {
      setYtAuthPending(false);
    }
  };

  const handleDisconnectYouTube = async () => {
    await api.logoutMusicGoogle();
    await refreshLibrary();
  };

  // Now Playing Deck right-side tab: Queue / Lyrics / Synth Presets
  const [deckSideTab, setDeckSideTab] = useState<"queue" | "lyrics" | "synth">("queue");
  const [lyrics, setLyrics] = useState<MusicLyricsResponse | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const activeLyricRef = useRef<HTMLDivElement | null>(null);

  // Load YouTube Music Home feed
  useEffect(() => {
    let active = true;
    api
      .getMusicHome(selectedChip || undefined)
      .then((res) => {
        if (active) setHomeData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setHomeLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedChip]);

  // Debounced live search as you type (Limusic behavior)
  useEffect(() => {
    if (tab !== "search") return;
    const q = searchQuery.trim();
    if (!q) {
      return;
    }
    const timer = window.setTimeout(() => {
      setSearching(true);
      api
        .searchMusic(q, searchFilter === "all" ? undefined : searchFilter)
        .then((res) => setSearchResults(res))
        .finally(() => setSearching(false));
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchQuery, searchFilter, tab]);

  // Fetch synced lyrics whenever current track changes
  useEffect(() => {
    if (!currentTrack || isSynthMode) return;
    let active = true;
    const t = window.setTimeout(() => {
      if (!active) return;
      setLyricsLoading(true);
      api
        .getMusicLyrics(currentTrack.artist, currentTrack.title)
        .then((res) => {
          if (active) setLyrics(res);
        })
        .catch(() => {
          if (active) setLyrics(null);
        })
        .finally(() => {
          if (active) setLyricsLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [currentTrack, isSynthMode]);

  const activeLyricIdx = useMemo(() => {
    if (!lyrics?.synced?.length) return -1;
    const ms = currentTime * 1000;
    let idx = -1;
    for (let i = 0; i < lyrics.synced.length; i++) {
      if (lyrics.synced[i].time_ms <= ms) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, currentTime]);

  useEffect(() => {
    if (deckSideTab === "lyrics" && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeLyricIdx, deckSideTab]);

  const openRemoteCollection = async (browseId: string) => {
    setTab("collection");
    setCollectionLoading(true);
    try {
      const col = await api.getMusicCollection(browseId);
      setCollection(col);
    } finally {
      setCollectionLoading(false);
    }
  };

  const openLocalPlaylist = (p: MusicPlaylist) => {
    setSelectedLocalPlaylist(p);
    setTab("local_playlist");
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    await api.createMusicPlaylist({ name: newPlaylistName.trim() });
    setNewPlaylistName("");
    setShowNewPlaylist(false);
    await refreshLibrary();
  };

  const handleItemClick = (item: MusicTrack) => {
    if (item.browse_id && !item.video_id) {
      void openRemoteCollection(item.browse_id);
      return;
    }
    if (item.video_id) {
      playTrack(item, undefined, true);
    }
  };

  // Keep local playlist view synced after mutations
  const activeLocalPlaylist = useMemo(() => {
    if (!selectedLocalPlaylist) return null;
    return (
      library?.playlists.find((p) => p.id === selectedLocalPlaylist.id) ||
      selectedLocalPlaylist
    );
  }, [library, selectedLocalPlaylist]);

  const allLikedTracks = useMemo(() => {
    const seen = new Set<string>();
    const out: MusicTrack[] = [];
    for (const t of [...(library?.likes || []), ...(library?.yt_likes || [])]) {
      const key = t.video_id || t.title;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(t);
    }
    return out;
  }, [library]);

  const familiarArtists = useMemo(() => {
    const counts = new Map<string, number>();
    for (const h of library?.history || []) {
      if (h.artist) counts.set(h.artist, (counts.get(h.artist) || 0) + 1);
    }
    for (const l of library?.yt_likes || []) {
      if (l.artist) counts.set(l.artist, (counts.get(l.artist) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([artist, plays]) => ({ artist, plays }));
  }, [library]);

  const [greetingPart, setGreetingPart] = useState("Welcome");

  useEffect(() => {
    const syncGreeting = () => {
      const hr = new Date().getHours();
      setGreetingPart(hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening");
    };
    const t = window.setTimeout(syncGreeting, 0);
    return () => window.clearTimeout(t);
  }, []);

  const greetingText = useMemo(() => {
    const name = library?.yt_auth?.channel_title;
    return name ? `${greetingPart}, ${name}` : `${greetingPart} // Focus Session`;
  }, [greetingPart, library?.yt_auth?.channel_title]);

  const currentLiked = Boolean(currentTrack?.video_id && likedIds.has(currentTrack.video_id));

  // ---------------------------------------------------------------------------
  // STATE 1: NOW PLAYING DECK (Shown when playing a song, album, or playlist)
  // Matches the exact previous MusicView aesthetic extended in #141617 / #D4BE98 / #E78A4E
  // ---------------------------------------------------------------------------
  if (deckOpen) {
    return (
      <div className="flex flex-1 min-h-0 flex-col gap-3">
        {/* Top Switcher back into Limusic Library/Home/Search/Stats */}
        <div className="dot-matrix-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDeckOpen(false)}
              className="flex items-center gap-1.5 rounded-full border border-[#D4BE98]/20 bg-[#141617]/70 px-3 py-1 font-mono-tech text-[11px] text-[#D4BE98] transition hover:border-[#E78A4E] hover:text-[#E78A4E]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              LIMUSIC BROWSE
            </button>
            <div className="hidden sm:flex items-center gap-1 pl-2 font-mono-tech text-[11px]">
              {(
                [
                  { id: "home", label: "Home" },
                  { id: "search", label: "Search" },
                  { id: "library", label: "Library" },
                  { id: "stats", label: "Stats" },
                ] as const
              ).map((nav) => (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => {
                    setTab(nav.id);
                    setDeckOpen(false);
                  }}
                  className="rounded-full px-2.5 py-1 text-[#9B8B70] transition hover:bg-[#D4BE98]/10 hover:text-[#D4BE98]"
                >
                  {nav.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 font-mono-tech text-[11px]">
            <button
              type="button"
              onClick={() => {
                const speeds = [0.75, 0.9, 1, 1.1, 1.25, 1.5];
                const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
                setPlaybackRate(next);
              }}
              className="rounded-full border border-[#D4BE98]/15 bg-[#141617]/70 px-2.5 py-1 text-[#D4BE98] hover:border-[#E78A4E]"
              title="Cycle Tempo"
            >
              {playbackRate}x TEMPO
            </button>
            <button
              type="button"
              onClick={toggleAutomix}
              className={`flex items-center gap-1 rounded-full border px-2.5 py-1 transition ${
                automix
                  ? "border-[#E78A4E]/60 bg-[#E78A4E]/15 text-[#E78A4E]"
                  : "border-[#D4BE98]/15 text-[#9B8B70]"
              }`}
              title="AutoMix Radio keeps queue playing"
            >
              <InfinityIcon className="h-3 w-3" /> AUTOMIX
            </button>
          </div>
        </div>

        <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Now Playing Deck (Matching original MusicView look in warm tonality) */}
          <section
            className="dot-matrix-surface relative flex flex-col justify-between overflow-hidden rounded-2xl p-6 lg:col-span-7"
            style={{
              boxShadow: "inset 0 0 110px rgba(231, 138, 78, 0.14)",
            }}
          >
            <div
              className="pointer-events-none absolute -left-20 -top-20 h-72 w-72 rounded-full blur-3xl transition-colors duration-700"
              style={{ backgroundColor: "rgba(231, 138, 78, 0.18)" }}
            />

            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#D4BE98]/12 pb-4">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-[#E78A4E]" />
                <span className="font-mono-tech text-[11px] uppercase tracking-widest text-[#D4BE98]">
                  LIMUSIC // NOW PLAYING DECK
                </span>
              </div>

              <div className="flex rounded-full border border-[#D4BE98]/15 bg-[#141617]/75 p-0.5 font-mono-tech text-[11px]">
                <button
                  type="button"
                  onClick={() => setVideoMode(false)}
                  className={`rounded-full px-3 py-1 transition ${
                    !videoMode
                      ? "bg-[#D4BE98] text-[#141617] font-semibold"
                      : "text-[#9B8B70] hover:text-[#D4BE98]"
                  }`}
                >
                  AUDIO DECK
                </button>
                <button
                  type="button"
                  disabled={isSynthMode}
                  onClick={() => setVideoMode(true)}
                  className={`flex items-center gap-1 rounded-full px-3 py-1 transition disabled:opacity-40 ${
                    videoMode
                      ? "bg-[#E78A4E] text-[#141617] font-semibold"
                      : "text-[#9B8B70] hover:text-[#D4BE98]"
                  }`}
                >
                  <PlayCircle className="h-3 w-3" /> YT VIDEO
                </button>
              </div>
            </div>

            {/* Center Disc + Dot-Matrix Visualizer OR Video View */}
            <div className="relative z-10 my-4 flex flex-1 flex-col items-center justify-center">
              {videoMode && currentTrack?.video_id ? (
                <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#D4BE98]/20 bg-black aspect-video">
                  <iframe
                    className="h-full w-full"
                    src={`https://www.youtube-nocookie.com/embed/${currentTrack.video_id}?rel=0`}
                    title={nowPlayingTitle}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : (
                <div className="flex w-full max-w-lg flex-col items-center">
                  <div
                    className={`relative flex h-36 w-36 items-center justify-center rounded-full border border-[#D4BE98]/25 bg-[#141617]/80 overflow-hidden transition-transform ${
                      isPlaying ? "animate-[spin_12s_linear_infinite]" : ""
                    }`}
                    style={{
                      boxShadow: isPlaying
                        ? "0 0 45px rgba(231, 138, 78, 0.25)"
                        : "none",
                    }}
                  >
                    {nowPlayingThumb ? (
                      <img
                        src={nowPlayingThumb}
                        alt={nowPlayingTitle}
                        className="h-full w-full object-cover opacity-80"
                      />
                    ) : (
                      <>
                        <div className="absolute inset-4 rounded-full border border-[#D4BE98]/15" />
                        <div className="absolute inset-8 rounded-full border border-dashed border-[#D4BE98]/25" />
                        <Disc3 className="h-8 w-8 text-[#D4BE98]" />
                      </>
                    )}
                    <div className="absolute h-6 w-6 rounded-full border border-[#D4BE98]/40 bg-[#141617]" />
                    <span className="absolute right-4 top-5 h-2 w-2 rounded-full bg-[#E78A4E]" />
                  </div>

                  {/* 16-column Dot-Matrix Audio Visualizer */}
                  <div
                    aria-label="Dot Matrix Audio Visualizer"
                    className="mt-6 flex h-24 w-full items-end justify-center gap-2 rounded-2xl border border-[#D4BE98]/12 bg-[#141617]/70 px-5 py-3"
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
                                    ? "bg-[#E78A4E]"
                                    : lit
                                    ? "bg-[#D4BE98]"
                                    : "bg-[#D4BE98]/12"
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

              <div className="mt-4 text-center max-w-md">
                <h2 className="font-dot text-xl sm:text-2xl tracking-wider text-[#D4BE98] truncate">
                  {nowPlayingTitle.toUpperCase()}
                </h2>
                <p className="mt-1 font-mono-tech text-xs text-[#9B8B70] truncate">
                  {nowPlayingArtist}
                  {currentTrack?.album ? ` • ${currentTrack.album}` : ""}
                </p>
              </div>

              {/* Live Seekbar (for YouTube tracks) */}
              {!isSynthMode && (
                <div className="mt-3 flex w-full max-w-md items-center gap-2.5 font-mono-tech text-[10px] text-[#9B8B70]">
                  <span className="w-9 text-right">{formatTime(currentTime)}</span>
                  <input
                    type="range"
                    min={0}
                    max={duration || 100}
                    value={Math.min(currentTime, duration || 100)}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    className="h-1 flex-1 accent-[#E78A4E] cursor-pointer"
                  />
                  <span className="w-9">{duration ? formatTime(duration) : currentTrack?.duration || "0:00"}</span>
                </div>
              )}
            </div>

            {/* Transport Controls */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#D4BE98]/12 pt-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  aria-label="Shuffle"
                  className={`rounded-full border p-2 transition ${
                    shuffle
                      ? "border-[#E78A4E] bg-[#E78A4E]/15 text-[#E78A4E]"
                      : "border-[#D4BE98]/15 text-[#9B8B70] hover:text-[#D4BE98]"
                  }`}
                >
                  <Shuffle className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={prevTrack}
                  aria-label="Previous track"
                  className="rounded-full border border-[#D4BE98]/18 bg-[#141617]/70 p-2.5 text-[#D4BE98] transition hover:border-[#E78A4E]"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? "Pause" : "Play"}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[#E78A4E] text-[#141617] transition hover:scale-105 active:scale-95"
                >
                  {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
                </button>
                <button
                  type="button"
                  onClick={nextTrack}
                  aria-label="Next track"
                  className="rounded-full border border-[#D4BE98]/18 bg-[#141617]/70 p-2.5 text-[#D4BE98] transition hover:border-[#E78A4E]"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={cycleRepeat}
                  aria-label="Repeat"
                  className={`rounded-full border p-2 transition ${
                    repeatMode !== "off"
                      ? "border-[#E78A4E] bg-[#E78A4E]/15 text-[#E78A4E]"
                      : "border-[#D4BE98]/15 text-[#9B8B70] hover:text-[#D4BE98]"
                  }`}
                >
                  {repeatMode === "one" ? (
                    <Repeat1 className="h-3.5 w-3.5" />
                  ) : (
                    <Repeat className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              <div className="flex items-center gap-2">
                {currentTrack?.video_id && (
                  <button
                    type="button"
                    onClick={() => void toggleLike(currentTrack)}
                    className={`rounded-full border p-2 transition ${
                      currentLiked
                        ? "border-[#E78A4E] bg-[#E78A4E]/20 text-[#E78A4E]"
                        : "border-[#D4BE98]/15 text-[#9B8B70] hover:text-[#D4BE98]"
                    }`}
                    title="Like song"
                  >
                    <Heart className={`h-3.5 w-3.5 ${currentLiked ? "fill-current" : ""}`} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleMute}
                  className="text-[#9B8B70] hover:text-[#D4BE98]"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={muted ? 0 : volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="h-1 w-24 accent-[#E78A4E] cursor-pointer"
                />

                {currentTrack?.video_id && (
                  <a
                    href={`https://music.youtube.com/watch?v=${currentTrack.video_id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="hidden sm:flex items-center gap-1 rounded-full border border-[#D4BE98]/18 bg-[#141617]/60 px-2.5 py-1.5 font-mono-tech text-[10px] text-[#D4BE98] hover:border-[#E78A4E]"
                  >
                    YTM <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                )}
              </div>
            </div>
          </section>

          {/* Right Panel: Up Next Queue / Synced Lyrics / Focus Synth Presets */}
          <aside className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2 border-b border-[#D4BE98]/12 pb-3">
              <div className="flex rounded-full border border-[#D4BE98]/15 bg-[#141617]/75 p-0.5 font-mono-tech text-[11px]">
                {(
                  [
                    { id: "queue", label: `QUEUE (${queue.length})` },
                    { id: "lyrics", label: "LYRICS" },
                    { id: "synth", label: "SYNTH" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDeckSideTab(t.id)}
                    className={`rounded-full px-3 py-1 transition ${
                      deckSideTab === t.id
                        ? "bg-[#E78A4E] text-[#141617] font-semibold"
                        : "text-[#9B8B70] hover:text-[#D4BE98]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {currentTrack?.video_id && (
                <button
                  type="button"
                  onClick={() => void startRadioFor(currentTrack)}
                  className="flex items-center gap-1 rounded-full border border-[#D4BE98]/18 px-2.5 py-1 font-mono-tech text-[10px] text-[#D4BE98] hover:border-[#E78A4E] hover:text-[#E78A4E]"
                >
                  <Radio className="h-3 w-3" /> RADIO
                </button>
              )}
            </div>

            {deckSideTab === "queue" && (
              <div className="mt-3 flex-1 space-y-2 overflow-y-auto slim-scroll pr-1">
                {queue.map((track, idx) => {
                  const active = idx === queueIndex;
                  return (
                    <button
                      key={`${track.video_id || track.title}-${idx}`}
                      type="button"
                      onClick={() => playTrack(track, queue, true)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition ${
                        active
                          ? "border-[#E78A4E] bg-[#E78A4E]/12"
                          : "border-[#D4BE98]/12 bg-[#141617]/55 hover:border-[#D4BE98]/35"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {track.thumbnail ? (
                          <img
                            src={track.thumbnail}
                            alt=""
                            className="h-9 w-9 shrink-0 rounded-lg object-cover border border-[#D4BE98]/15"
                          />
                        ) : (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D4BE98]/15 bg-[#141617] font-mono-tech text-xs text-[#E78A4E]">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#D4BE98]">
                            {track.title}
                          </div>
                          <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
                            {track.artist}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono-tech text-[10px] text-[#9B8B70]">
                        {active && isPlaying ? "NOW" : track.duration || "LOOP"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {deckSideTab === "lyrics" && (
              <div className="mt-3 flex-1 overflow-y-auto slim-scroll pr-1 space-y-2.5">
                {isSynthMode ? (
                  <div className="flex h-full flex-col items-center justify-center text-center p-4">
                    <Mic2 className="h-6 w-6 text-[#9B8B70]" />
                    <p className="mt-2 font-mono-tech text-xs text-[#9B8B70]">
                      INSTRUMENTAL SYNTH CHANNEL // NO VOCALS
                    </p>
                  </div>
                ) : lyricsLoading ? (
                  <div className="py-12 text-center font-mono-tech text-xs text-[#9B8B70]">
                    FETCHING SYNCED LYRICS (LRCLIB)...
                  </div>
                ) : lyrics?.synced && lyrics.synced.length > 0 ? (
                  lyrics.synced.map((line, idx) => {
                    const active = idx === activeLyricIdx;
                    return (
                      <div
                        key={`${line.time_ms}-${idx}`}
                        ref={active ? activeLyricRef : null}
                        onClick={() => seekTo(line.time_ms / 1000)}
                        className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-sm transition ${
                          active
                            ? "bg-[#E78A4E]/15 font-semibold text-[#E78A4E]"
                            : idx < activeLyricIdx
                            ? "text-[#9B8B70]/65 hover:text-[#D4BE98]"
                            : "text-[#D4BE98]/80 hover:text-[#D4BE98]"
                        }`}
                      >
                        {line.text}
                      </div>
                    );
                  })
                ) : lyrics?.plain ? (
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#D4BE98]/85">
                    {lyrics.plain}
                  </pre>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center text-center p-4">
                    <Mic2 className="h-6 w-6 text-[#9B8B70]" />
                    <p className="mt-2 font-mono-tech text-xs text-[#9B8B70]">
                      NO SYNCED LYRICS FOUND FOR THIS TRACK
                    </p>
                  </div>
                )}
              </div>
            )}

            {deckSideTab === "synth" && (
              <div className="mt-3 flex-1 space-y-2 overflow-y-auto slim-scroll pr-1">
                {synthTracks.map((track, idx) => {
                  const active = currentTrack?.title === track.title && isSynthMode;
                  return (
                    <button
                      key={track.title}
                      type="button"
                      onClick={() => playTrack(track, synthTracks, true)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition ${
                        active
                          ? "border-[#E78A4E] bg-[#E78A4E]/12"
                          : "border-[#D4BE98]/12 bg-[#141617]/55 hover:border-[#D4BE98]/35"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D4BE98]/15 bg-[#141617] font-mono-tech text-xs text-[#E78A4E]">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#D4BE98]">
                            {track.title}
                          </div>
                          <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
                            {track.subtitle}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono-tech text-[10px] text-[#9B8B70]">LOOP</span>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // STATE 2: LIMUSIC BROWSE INTERFACE (Home / Search / Library / Stats / Collection)
  // ---------------------------------------------------------------------------
  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3">
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Limusic Sidebar */}
        <aside className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-3.5 lg:col-span-3">
          <div className="flex items-center justify-between border-b border-[#D4BE98]/12 pb-2.5 px-1">
            <div className="flex items-center gap-2">
              <Disc3 className="h-4 w-4 text-[#E78A4E]" />
              <span className="font-dot text-sm tracking-widest text-[#D4BE98]">LIMUSIC</span>
            </div>
            {hasActiveSession && (
              <button
                type="button"
                onClick={() => setDeckOpen(true)}
                className="rounded-full border border-[#E78A4E]/60 bg-[#E78A4E]/15 px-2 py-0.5 font-mono-tech text-[10px] text-[#E78A4E]"
              >
                DECK
              </button>
            )}
          </div>

          <nav className="mt-2.5 space-y-1">
            {(
              [
                { id: "home", label: "Home", icon: Home },
                { id: "search", label: "Search", icon: Search },
                { id: "library", label: "Library", icon: Library },
                { id: "stats", label: "Stats", icon: BarChart3 },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium transition ${
                    active
                      ? "bg-[#E78A4E]/15 text-[#E78A4E] border border-[#E78A4E]/45"
                      : "text-[#D4BE98]/80 hover:bg-[#D4BE98]/8 hover:text-[#D4BE98]"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Playlists Section */}
          <div className="mt-4 flex items-center justify-between border-t border-[#D4BE98]/12 pt-3 px-1">
            <span className="font-mono-tech text-[10px] uppercase tracking-widest text-[#9B8B70]">
              PLAYLISTS
            </span>
            <button
              type="button"
              onClick={() => setShowNewPlaylist((s) => !s)}
              className="rounded p-1 text-[#9B8B70] hover:bg-[#D4BE98]/10 hover:text-[#E78A4E]"
              title="New Playlist"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {showNewPlaylist && (
            <form onSubmit={handleCreatePlaylist} className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Playlist name..."
                className="flex-1 min-w-0 rounded-lg border border-[#D4BE98]/18 bg-[#141617] px-2.5 py-1 text-xs text-[#D4BE98] placeholder-[#9B8B70] outline-none focus:border-[#E78A4E]"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#E78A4E] px-2.5 py-1 font-mono-tech text-[10px] font-semibold text-[#141617]"
              >
                ADD
              </button>
            </form>
          )}

          <div className="mt-2 flex-1 space-y-1.5 overflow-y-auto slim-scroll pr-1">
            {/* Liked Songs Row */}
            <button
              type="button"
              onClick={() => {
                setLibrarySubTab("likes");
                setTab("library");
              }}
              className="flex w-full items-center gap-2.5 rounded-xl border border-[#D4BE98]/10 bg-[#141617]/50 p-2 text-left transition hover:border-[#E78A4E]/45"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E78A4E]/20 text-[#E78A4E]">
                <Heart className="h-4 w-4 fill-current" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-[#D4BE98]">Liked Songs</div>
                <div className="font-mono-tech text-[10px] text-[#9B8B70]">
                  {allLikedTracks.length} tracks
                </div>
              </div>
            </button>

            {(library?.playlists || []).map((p) => (
              <div
                key={p.id}
                className="group flex items-center justify-between gap-2 rounded-xl border border-[#D4BE98]/10 bg-[#141617]/40 p-2 transition hover:border-[#D4BE98]/30"
              >
                <button
                  type="button"
                  onClick={() => openLocalPlaylist(p)}
                  className="flex flex-1 items-center gap-2.5 min-w-0 text-left"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D4BE98]/15 bg-[#1B1E20] text-[#9B8B70]">
                    <ListMusic className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 truncate text-xs font-medium text-[#D4BE98]">
                      {p.pinned && <Pin className="h-2.5 w-2.5 shrink-0 text-[#E78A4E]" />}
                      <span className="truncate">{p.name}</span>
                    </div>
                    <div className="font-mono-tech text-[10px] text-[#9B8B70]">
                      {p.tracks.length} tracks
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => playCollection(p.tracks, 0, false)}
                  disabled={p.tracks.length === 0}
                  title="Play playlist"
                  className="opacity-0 group-hover:opacity-100 rounded-full bg-[#E78A4E] p-1.5 text-[#141617] transition disabled:opacity-0"
                >
                  <Play className="h-3 w-3" />
                </button>
              </div>
            ))}

            {(library?.yt_playlists || []).map((yp) => (
              <button
                key={yp.browse_id}
                type="button"
                onClick={() => void openRemoteCollection(yp.browse_id)}
                className="flex w-full items-center gap-2.5 rounded-xl border border-[#D4BE98]/10 bg-[#141617]/40 p-2 text-left transition hover:border-[#E78A4E]/45"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E78A4E]/30 bg-[#E78A4E]/10 text-[#E78A4E]">
                  <PlayCircle className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-[#D4BE98]">{yp.name}</div>
                  <div className="font-mono-tech text-[10px] text-[#9B8B70]">
                    YT • {yp.track_count} tracks
                  </div>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-2 space-y-1.5 border-t border-[#D4BE98]/12 pt-2.5">
            {library?.yt_auth?.connected ? (
              <div className="space-y-1.5">
                <div
                  className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 ${
                    library.yt_auth.last_error
                      ? "border-[#E78A4E]/50 bg-[#E78A4E]/10"
                      : "border-emerald-400/30 bg-emerald-400/5"
                  }`}
                >
                  <div className="min-w-0">
                    <div
                      className={`font-mono-tech text-[9px] uppercase ${
                        library.yt_auth.last_error ? "text-[#E78A4E]" : "text-emerald-300"
                      }`}
                    >
                      {library.yt_auth.last_error ? "YT API ACTION NEEDED" : "YT ACCOUNT SYNCED"}
                    </div>
                    <div className="truncate text-[11px] font-medium text-[#D4BE98]">
                      {library.yt_auth.channel_title || "Connected (Sync Pending)"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void refreshLibrary()}
                      title="Retry Sync"
                      className="rounded p-1 text-[#9B8B70] hover:text-[#E78A4E]"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnectYouTube()}
                      title="Disconnect YouTube Google account"
                      className="rounded p-1 text-[#9B8B70] hover:text-[#E78A4E]"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleConnectYouTube()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E78A4E]/45 bg-[#E78A4E]/10 px-3 py-2 font-mono-tech text-[10px] text-[#E78A4E] transition hover:bg-[#E78A4E]/20"
              >
                <Link2 className="h-3 w-3" />
                {ytAuthPending || library?.yt_auth?.auth_in_progress
                  ? "WAITING GOOGLE CONSENT..."
                  : "SIGN IN GOOGLE (YT MUSIC)"}
              </button>
            )}

            <button
              type="button"
              onClick={() => playTrack(synthTracks[0], synthTracks, true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#D4BE98]/18 bg-[#141617]/75 px-3 py-2 font-mono-tech text-[11px] text-[#D4BE98] transition hover:border-[#E78A4E] hover:text-[#E78A4E]"
            >
              <Radio className="h-3.5 w-3.5 text-[#E78A4E]" />
              SYNTH FOCUS RADIO
            </button>
          </div>
        </aside>

        {/* Main Limusic Content Pane */}
        <section className="dot-matrix-surface flex flex-col min-h-0 rounded-2xl p-4 sm:p-5 lg:col-span-9 overflow-hidden">
          {tab === "home" && (
            <div className="flex flex-1 flex-col min-h-0 gap-4">
              {/* Fixed-height Mood Chips Bar (never squishes vertically) */}
              <div className="flex shrink-0 items-center gap-2 overflow-x-auto no-scrollbar pb-1 border-b border-[#D4BE98]/10">
                <button
                  type="button"
                  onClick={() => setSelectedChip(null)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                    !selectedChip
                      ? "bg-[#E78A4E] text-[#141617] font-semibold"
                      : "bg-[#D4BE98]/8 text-[#D4BE98]/80 hover:bg-[#D4BE98]/15"
                  }`}
                >
                  All
                </button>
                {(homeData?.chips || []).map((chip) => (
                  <button
                    key={chip.params}
                    type="button"
                    onClick={() =>
                      setSelectedChip(selectedChip === chip.params ? null : chip.params)
                    }
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                      selectedChip === chip.params
                        ? "bg-[#E78A4E] text-[#141617] font-semibold"
                        : "bg-[#D4BE98]/8 text-[#D4BE98]/80 hover:bg-[#D4BE98]/15"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto slim-scroll pr-1 space-y-5">
                {/* Limusic Greeting + API Sync Banner if needed */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-dot text-xl sm:text-2xl tracking-wider text-[#D4BE98]">
                    {greetingText}
                  </h2>
                  {library?.yt_auth?.connected && (
                    <button
                      type="button"
                      onClick={() => void refreshLibrary(true)}
                      className="flex items-center gap-1.5 rounded-full border border-[#D4BE98]/18 bg-[#141617]/70 px-3 py-1 font-mono-tech text-[10px] text-[#D4BE98] hover:border-[#E78A4E] hover:text-[#E78A4E]"
                    >
                      <RefreshCw className="h-3 w-3" />
                      SYNC YT MUSIC
                    </button>
                  )}
                </div>

                {library?.yt_auth?.last_error && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E78A4E]/50 bg-[#E78A4E]/10 px-4 py-3">
                    <div className="min-w-0">
                      <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#E78A4E]">
                        YOUTUBE SYNC REQUIRES API ENABLEMENT
                      </div>
                      <p className="mt-0.5 text-xs text-[#D4BE98]">
                        {library.yt_auth.last_error}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {library.yt_auth.enable_api_url && (
                        <a
                          href={library.yt_auth.enable_api_url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 rounded-full bg-[#E78A4E] px-3.5 py-1.5 font-mono-tech text-[11px] font-semibold text-[#141617]"
                        >
                          ENABLE API <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => void refreshLibrary()}
                        className="rounded-full border border-[#D4BE98]/25 px-3 py-1.5 font-mono-tech text-[11px] text-[#D4BE98] hover:border-[#E78A4E]"
                      >
                        RETRY SYNC
                      </button>
                    </div>
                  </div>
                )}

                {/* Shortcuts & Quick Play Grid (Synced YT Playlists + Liked + Local, no images) */}
                <div>
                  <h2 className="font-dot text-sm tracking-widest text-[#D4BE98] mb-2.5">
                    SHORTCUTS & QUICK PLAY
                  </h2>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                    {allLikedTracks.length > 0 && (
                      <div className="group flex items-center justify-between gap-2 rounded-xl border border-[#E78A4E]/35 bg-[#E78A4E]/10 px-3 py-2.5 transition hover:border-[#E78A4E]">
                        <button
                          type="button"
                          onClick={() => {
                            setLibrarySubTab("likes");
                            setTab("library");
                          }}
                          className="flex flex-1 items-center gap-3 min-w-0 text-left"
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E78A4E]/20 text-[#E78A4E]">
                            <Heart className="h-4 w-4 fill-current" />
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-[#D4BE98]">
                              Liked Music
                            </div>
                            <div className="font-mono-tech text-[10px] text-[#9B8B70]">
                              AUTO PLAYLIST • {allLikedTracks.length}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => playCollection(allLikedTracks, 0, false)}
                          className="rounded-full bg-[#E78A4E] p-1.5 text-[#141617] opacity-0 group-hover:opacity-100 transition"
                        >
                          <Play className="h-3 w-3" />
                        </button>
                      </div>
                    )}

                    {(library?.yt_playlists || []).slice(0, 4).map((yp) => (
                      <button
                        key={`sc-yt-${yp.browse_id}`}
                        type="button"
                        onClick={() => void openRemoteCollection(yp.browse_id)}
                        className="flex items-center gap-3 rounded-xl border border-[#D4BE98]/15 bg-[#141617]/65 px-3 py-2.5 text-left transition hover:border-[#E78A4E]"
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E78A4E]/30 bg-[#E78A4E]/12 text-[#E78A4E]">
                          <PlayCircle className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#D4BE98]">{yp.name}</div>
                          <div className="font-mono-tech text-[10px] text-[#9B8B70]">
                            YT PLAYLIST • {yp.track_count}
                          </div>
                        </div>
                      </button>
                    ))}

                    {(library?.playlists || []).slice(0, 3).map((p) => (
                      <div
                        key={`sc-p-${p.id}`}
                        className="group flex items-center justify-between gap-2 rounded-xl border border-[#D4BE98]/12 bg-[#141617]/60 px-3 py-2.5 transition hover:border-[#E78A4E]/60"
                      >
                        <button
                          type="button"
                          onClick={() => openLocalPlaylist(p)}
                          className="flex flex-1 items-center gap-3 min-w-0 text-left"
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D4BE98]/15 bg-[#1B1E20] text-[#D4BE98]">
                            <ListMusic className="h-4 w-4 text-[#E78A4E]" />
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-[#D4BE98]">{p.name}</div>
                            <div className="font-mono-tech text-[10px] text-[#9B8B70]">
                              PLAYLIST • {p.tracks.length}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => playCollection(p.tracks, 0, false)}
                          disabled={p.tracks.length === 0}
                          className="rounded-full bg-[#E78A4E] p-1.5 text-[#141617] opacity-0 group-hover:opacity-100 transition disabled:opacity-0"
                        >
                          <Play className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {synthTracks.slice(0, 2).map((st) => (
                      <button
                        key={`sc-s-${st.title}`}
                        type="button"
                        onClick={() => playTrack(st, synthTracks, true)}
                        className="flex items-center gap-3 rounded-xl border border-[#D4BE98]/12 bg-[#141617]/60 px-3 py-2.5 text-left transition hover:border-[#E78A4E]/60"
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E78A4E]/30 bg-[#E78A4E]/15 text-[#E78A4E]">
                          <Disc3 className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#D4BE98]">{st.title}</div>
                          <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
                            {st.artist}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Jump Back In (Synced YouTube Likes + Recent History, no images) */}
                {(allLikedTracks.length > 0 || (library?.history.length || 0) > 0) && (
                  <div>
                    <h3 className="font-dot text-sm tracking-widest text-[#D4BE98] mb-2.5">
                      JUMP BACK IN
                    </h3>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {[...(library?.history || []), ...allLikedTracks]
                        .slice(0, 6)
                        .map((item, idx) => (
                          <button
                            key={`jbi-${item.video_id || item.title}-${idx}`}
                            type="button"
                            onClick={() => playTrack(item, allLikedTracks, true)}
                            className="group flex items-center justify-between gap-3 rounded-xl border border-[#D4BE98]/12 bg-[#141617]/55 px-3 py-2.5 text-left transition hover:border-[#E78A4E]/60"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-medium text-[#D4BE98]">
                                {item.title}
                              </div>
                              <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
                                {item.artist}
                                {item.duration ? ` • ${item.duration}` : ""}
                              </div>
                            </div>
                            <Play className="h-3.5 w-3.5 shrink-0 text-[#9B8B70] group-hover:text-[#E78A4E]" />
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {/* Familiar Artists (from History + YouTube Likes, no images) */}
                {familiarArtists.length > 0 && (
                  <div>
                    <h3 className="font-dot text-sm tracking-widest text-[#D4BE98] mb-2.5">
                      FAMILIAR ARTISTS
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-6">
                      {familiarArtists.map((fa, idx) => (
                        <button
                          key={fa.artist}
                          type="button"
                          onClick={() => {
                            setSearchQuery(fa.artist);
                            setTab("search");
                          }}
                          className="rounded-xl border border-[#D4BE98]/12 bg-[#141617]/55 p-3 text-left transition hover:border-[#E78A4E]"
                        >
                          <div className="font-mono-tech text-[10px] text-[#E78A4E]">
                            {String(idx + 1).padStart(2, "0")}
                          </div>
                          <div className="mt-1 truncate text-xs font-medium text-[#D4BE98]">
                            {fa.artist}
                          </div>
                          <div className="font-mono-tech text-[10px] text-[#9B8B70]">
                            {fa.plays} tracks
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* YouTube Music Home Shelves (Clean typographic cards, no images) */}
                {homeLoading ? (
                  <div className="py-12 text-center font-mono-tech text-xs text-[#9B8B70]">
                    LOADING YOUTUBE MUSIC FEED...
                  </div>
                ) : (
                  (homeData?.shelves || []).map((shelf) => (
                    <div key={shelf.title}>
                      <h3 className="font-dot text-sm tracking-widest text-[#D4BE98] mb-2.5">
                        {shelf.title.toUpperCase()}
                      </h3>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                        {shelf.items.slice(0, 8).map((item, idx) => (
                          <button
                            key={`${item.video_id || item.browse_id || item.title}-${idx}`}
                            type="button"
                            onClick={() => handleItemClick(item)}
                            className="group flex flex-col justify-between gap-2 rounded-xl border border-[#D4BE98]/12 bg-[#141617]/55 p-3.5 text-left transition hover:border-[#E78A4E]/65 hover:bg-[#191C1E]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="rounded border border-[#D4BE98]/15 bg-[#1B1E20] px-1.5 py-0.5 font-mono-tech text-[9px] uppercase tracking-wider text-[#9B8B70]">
                                {item.kind === "collection" ? "PLAYLIST" : "TRACK"}
                              </span>
                              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E78A4E]/15 text-[#E78A4E] transition group-hover:bg-[#E78A4E] group-hover:text-[#141617]">
                                <Play className="h-3 w-3 ml-0.5" />
                              </span>
                            </div>
                            <div className="min-w-0 pt-1">
                              <div className="line-clamp-2 text-xs font-medium text-[#D4BE98] group-hover:text-white">
                                {item.title}
                              </div>
                              <div className="mt-1 truncate font-mono-tech text-[10px] text-[#9B8B70]">
                                {item.subtitle || item.artist}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "search" && (
            <div className="flex flex-1 flex-col min-h-0">
              <div className="flex flex-wrap items-center gap-2 border-b border-[#D4BE98]/12 pb-3">
                <div className="flex flex-1 min-w-[220px] items-center gap-2 rounded-xl border border-[#D4BE98]/18 bg-[#141617]/80 px-3 py-2">
                  <Search className="h-4 w-4 text-[#9B8B70]" />
                  <input
                    autoFocus
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search YouTube Music songs, albums, playlists..."
                    className="w-full bg-transparent text-xs text-[#D4BE98] placeholder-[#9B8B70] outline-none"
                  />
                </div>
                <div className="flex rounded-full border border-[#D4BE98]/15 bg-[#141617]/75 p-0.5 font-mono-tech text-[11px]">
                  {(["all", "songs", "albums", "playlists", "videos"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setSearchFilter(f)}
                      className={`rounded-full px-2.5 py-1 uppercase transition ${
                        searchFilter === f
                          ? "bg-[#E78A4E] text-[#141617] font-semibold"
                          : "text-[#9B8B70] hover:text-[#D4BE98]"
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-3 flex-1 space-y-4 overflow-y-auto slim-scroll pr-1">
                {searching && (
                  <div className="py-8 text-center font-mono-tech text-xs text-[#9B8B70]">
                    SEARCHING YOUTUBE MUSIC...
                  </div>
                )}

                {!searching && searchResults?.top_result && (
                  <div className="rounded-xl border border-[#E78A4E]/35 bg-[#E78A4E]/8 p-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <img
                        src={searchResults.top_result.thumbnail || ""}
                        alt=""
                        className="h-14 w-14 rounded-lg object-cover border border-[#D4BE98]/20"
                      />
                      <div className="min-w-0">
                        <span className="font-mono-tech text-[10px] text-[#E78A4E]">TOP RESULT</span>
                        <div className="truncate text-sm font-semibold text-[#D4BE98]">
                          {searchResults.top_result.title}
                        </div>
                        <div className="truncate font-mono-tech text-[11px] text-[#9B8B70]">
                          {searchResults.top_result.subtitle}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleItemClick(searchResults.top_result!)}
                      className="shrink-0 rounded-full bg-[#E78A4E] px-4 py-2 font-mono-tech text-xs font-semibold text-[#141617]"
                    >
                      PLAY
                    </button>
                  </div>
                )}

                {!searching &&
                  (searchResults?.shelves || []).map((shelf) => (
                    <div key={shelf.title} className="space-y-1.5">
                      <h3 className="font-mono-tech text-[11px] uppercase tracking-widest text-[#9B8B70]">
                        {shelf.title}
                      </h3>
                      {shelf.items.map((item, idx) => {
                        const liked = Boolean(item.video_id && likedIds.has(item.video_id));
                        return (
                          <div
                            key={`${item.video_id || item.browse_id || item.title}-${idx}`}
                            className="flex items-center justify-between gap-3 rounded-xl border border-[#D4BE98]/10 bg-[#141617]/55 px-3 py-2 transition hover:border-[#D4BE98]/30"
                          >
                            <button
                              type="button"
                              onClick={() => handleItemClick(item)}
                              className="flex flex-1 items-center gap-3 min-w-0 text-left"
                            >
                              <img
                                src={item.thumbnail || ""}
                                alt=""
                                className="h-10 w-10 shrink-0 rounded-lg object-cover bg-[#1B1E20]"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-[#D4BE98]">
                                  {item.title}
                                </div>
                                <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
                                  {item.subtitle || item.artist}
                                </div>
                              </div>
                            </button>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {item.video_id && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void toggleLike(item)}
                                    title="Like"
                                    className={`rounded p-1.5 ${
                                      liked ? "text-[#E78A4E]" : "text-[#9B8B70] hover:text-[#D4BE98]"
                                    }`}
                                  >
                                    <Heart className={`h-3.5 w-3.5 ${liked ? "fill-current" : ""}`} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAddTargetTrack(item)}
                                    title="Add to playlist"
                                    className="rounded p-1.5 text-[#9B8B70] hover:text-[#D4BE98]"
                                  >
                                    <ListPlus className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => addToQueue(item)}
                                    title="Queue"
                                    className="rounded px-2 py-1 font-mono-tech text-[10px] text-[#9B8B70] hover:text-[#E78A4E]"
                                  >
                                    +Q
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void startRadioFor(item)}
                                    title="Start Radio"
                                    className="rounded p-1.5 text-[#9B8B70] hover:text-[#E78A4E]"
                                  >
                                    <Radio className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}

                {!searching && !searchQuery.trim() && (
                  <div className="flex h-48 flex-col items-center justify-center text-center">
                    <Search className="h-7 w-7 text-[#9B8B70]" />
                    <p className="mt-2 font-mono-tech text-xs text-[#9B8B70]">
                      TYPE ANY SONG, ARTIST, ALBUM, OR PLAYLIST TO SEARCH YOUTUBE MUSIC
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "library" && (
            <div className="flex flex-1 flex-col min-h-0">
              <div className="flex items-center justify-between border-b border-[#D4BE98]/12 pb-3">
                <div className="flex rounded-full border border-[#D4BE98]/15 bg-[#141617]/75 p-0.5 font-mono-tech text-[11px]">
                  {(["likes", "playlists", "history"] as const).map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setLibrarySubTab(sub)}
                      className={`rounded-full px-3 py-1 uppercase transition ${
                        librarySubTab === sub
                          ? "bg-[#E78A4E] text-[#141617] font-semibold"
                          : "text-[#9B8B70] hover:text-[#D4BE98]"
                      }`}
                    >
                      {sub}
                    </button>
                  ))}
                </div>
                {librarySubTab === "likes" && (library?.likes.length || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => playCollection(library!.likes, 0, false)}
                    className="rounded-full bg-[#E78A4E] px-3.5 py-1.5 font-mono-tech text-[11px] font-semibold text-[#141617]"
                  >
                    PLAY LIKED
                  </button>
                )}
              </div>

              <div className="mt-3 flex-1 space-y-2 overflow-y-auto slim-scroll pr-1">
                {librarySubTab === "likes" &&
                  allLikedTracks.map((t, i) => (
                    <div
                      key={`${t.video_id || t.title}-${i}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#D4BE98]/12 bg-[#141617]/55 p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => playTrack(t, allLikedTracks, true)}
                        className="flex flex-1 items-center gap-3 min-w-0 text-left"
                      >
                        <img
                          src={t.thumbnail || ""}
                          alt=""
                          className="h-10 w-10 rounded-lg object-cover bg-[#1B1E20]"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#D4BE98]">{t.title}</div>
                          <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
                            {t.artist}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleLike(t)}
                        className="p-1.5 text-[#E78A4E]"
                      >
                        <Heart className="h-3.5 w-3.5 fill-current" />
                      </button>
                    </div>
                  ))}

                {librarySubTab === "playlists" && (
                  <>
                    {(library?.yt_playlists || []).map((yp) => (
                      <button
                        key={`lib-yt-${yp.browse_id}`}
                        type="button"
                        onClick={() => void openRemoteCollection(yp.browse_id)}
                        className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#E78A4E]/25 bg-[#141617]/55 p-3 text-left hover:border-[#E78A4E]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={yp.cover_url || ""}
                            alt=""
                            className="h-12 w-12 rounded-lg object-cover bg-[#1B1E20]"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-[#D4BE98]">{yp.name}</div>
                            <div className="font-mono-tech text-[10px] text-[#E78A4E]">
                              YOUTUBE ACCOUNT • {yp.track_count} TRACKS
                            </div>
                          </div>
                        </div>
                        <Play className="h-4 w-4 text-[#E78A4E]" />
                      </button>
                    ))}
                    {(library?.playlists || []).map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#D4BE98]/12 bg-[#141617]/55 p-3"
                      >
                        <button
                          type="button"
                          onClick={() => openLocalPlaylist(p)}
                          className="flex flex-1 items-center gap-3 min-w-0 text-left"
                        >
                          <img
                            src={p.cover_url || ""}
                            alt=""
                            className="h-12 w-12 rounded-lg object-cover bg-[#1B1E20]"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-[#D4BE98]">{p.name}</div>
                            <div className="font-mono-tech text-[10px] text-[#9B8B70]">
                              {p.tracks.length} TRACKS
                            </div>
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await api.updateMusicPlaylist(p.id, { pinned: !p.pinned });
                              await refreshLibrary();
                            }}
                            className={`rounded p-1.5 ${
                              p.pinned ? "text-[#E78A4E]" : "text-[#9B8B70] hover:text-[#D4BE98]"
                            }`}
                            title="Pin playlist"
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteMusicPlaylist(p.id);
                              await refreshLibrary();
                            }}
                            className="rounded p-1.5 text-[#9B8B70] hover:text-[#E78A4E]"
                            title="Delete playlist"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </>
                )}

                {librarySubTab === "history" &&
                  (library?.history || []).map((h, i) => (
                    <button
                      key={`${h.id}-${i}`}
                      type="button"
                      onClick={() => playTrack(h, undefined, true)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#D4BE98]/10 bg-[#141617]/55 p-2.5 text-left hover:border-[#D4BE98]/30"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <History className="h-4 w-4 shrink-0 text-[#9B8B70]" />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#D4BE98]">{h.title}</div>
                          <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
                            {h.artist}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono-tech text-[10px] text-[#9B8B70]">
                        {new Date(h.played_at).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {tab === "stats" && (
            <div className="flex flex-1 flex-col min-h-0 overflow-y-auto slim-scroll space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  { label: "TOTAL PLAYS", value: library?.stats.total_plays ?? 0 },
                  { label: "MINUTES LISTENED", value: library?.stats.total_minutes ?? 0 },
                  { label: "LIKED TRACKS", value: allLikedTracks.length },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl border border-[#D4BE98]/14 bg-[#141617]/65 p-4"
                  >
                    <div className="font-mono-tech text-[10px] text-[#9B8B70]">{stat.label}</div>
                    <div className="mt-1 font-dot text-3xl text-[#E78A4E]">{stat.value}</div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[#D4BE98]/14 bg-[#141617]/65 p-4">
                <h3 className="font-dot text-sm tracking-widest text-[#D4BE98] mb-3">
                  TOP ARTISTS
                </h3>
                <div className="space-y-2.5">
                  {familiarArtists.map((a) => {
                    const max = Math.max(1, familiarArtists[0]?.plays || 1);
                    const pct = Math.round((a.plays / max) * 100);
                    return (
                      <div key={a.artist} className="space-y-1">
                        <div className="flex justify-between font-mono-tech text-xs">
                          <span className="text-[#D4BE98]">{a.artist}</span>
                          <span className="text-[#9B8B70]">{a.plays} tracks</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#D4BE98]/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#E78A4E]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {familiarArtists.length === 0 && (
                    <p className="font-mono-tech text-xs text-[#9B8B70]">
                      Play or sync tracks in Limusic to populate listening telemetry.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "collection" && (
            <div className="flex flex-1 flex-col min-h-0">
              {collectionLoading ? (
                <div className="py-12 text-center font-mono-tech text-xs text-[#9B8B70]">
                  LOADING COLLECTION...
                </div>
              ) : collection ? (
                <>
                  <div className="flex flex-wrap items-end gap-4 border-b border-[#D4BE98]/12 pb-4">
                    <img
                      src={collection.thumbnail || ""}
                      alt=""
                      className="h-24 w-24 rounded-xl object-cover border border-[#D4BE98]/20 bg-[#1B1E20]"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="font-mono-tech text-[10px] text-[#E78A4E]">
                        ALBUM / PLAYLIST
                      </div>
                      <h2 className="font-dot text-2xl text-[#D4BE98] truncate">
                        {collection.title}
                      </h2>
                      <p className="font-mono-tech text-xs text-[#9B8B70]">
                        {collection.subtitle}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => playCollection(collection.tracks, 0, false)}
                          className="flex items-center gap-1.5 rounded-full bg-[#E78A4E] px-4 py-1.5 font-mono-tech text-xs font-semibold text-[#141617]"
                        >
                          <Play className="h-3.5 w-3.5" /> PLAY ALL
                        </button>
                        <button
                          type="button"
                          onClick={() => playCollection(collection.tracks, 0, true)}
                          className="flex items-center gap-1.5 rounded-full border border-[#D4BE98]/20 px-3.5 py-1.5 font-mono-tech text-xs text-[#D4BE98]"
                        >
                          <Shuffle className="h-3.5 w-3.5" /> SHUFFLE
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto slim-scroll pr-1">
                    {collection.tracks.map((t, idx) => (
                      <div
                        key={`${t.video_id}-${idx}`}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#D4BE98]/10 bg-[#141617]/55 px-3 py-2 hover:border-[#D4BE98]/30"
                      >
                        <button
                          type="button"
                          onClick={() => playCollection(collection.tracks, idx, false)}
                          className="flex flex-1 items-center gap-3 min-w-0 text-left"
                        >
                          <span className="w-5 font-mono-tech text-[10px] text-[#9B8B70]">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-[#D4BE98]">
                              {t.title}
                            </div>
                            <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
                              {t.artist}
                            </div>
                          </div>
                        </button>
                        <span className="font-mono-tech text-[10px] text-[#9B8B70]">
                          {t.duration}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          )}

          {tab === "local_playlist" && activeLocalPlaylist && (
            <div className="flex flex-1 flex-col min-h-0">
              <div className="flex flex-wrap items-end gap-4 border-b border-[#D4BE98]/12 pb-4">
                <div className="h-24 w-24 overflow-hidden rounded-xl border border-[#D4BE98]/20 bg-[#1B1E20]">
                  {activeLocalPlaylist.cover_url ? (
                    <img
                      src={activeLocalPlaylist.cover_url}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <ListMusic className="m-auto mt-8 h-8 w-8 text-[#9B8B70]" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-mono-tech text-[10px] text-[#E78A4E]">SAVED PLAYLIST</div>
                  <h2 className="font-dot text-2xl text-[#D4BE98] truncate">
                    {activeLocalPlaylist.name}
                  </h2>
                  <p className="text-xs text-[#9B8B70]">{activeLocalPlaylist.description}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={activeLocalPlaylist.tracks.length === 0}
                      onClick={() => playCollection(activeLocalPlaylist.tracks, 0, false)}
                      className="flex items-center gap-1.5 rounded-full bg-[#E78A4E] px-4 py-1.5 font-mono-tech text-xs font-semibold text-[#141617] disabled:opacity-40"
                    >
                      <Play className="h-3.5 w-3.5" /> PLAY ALL
                    </button>
                    <button
                      type="button"
                      disabled={activeLocalPlaylist.tracks.length === 0}
                      onClick={() => playCollection(activeLocalPlaylist.tracks, 0, true)}
                      className="flex items-center gap-1.5 rounded-full border border-[#D4BE98]/20 px-3.5 py-1.5 font-mono-tech text-xs text-[#D4BE98] disabled:opacity-40"
                    >
                      <Shuffle className="h-3.5 w-3.5" /> SHUFFLE
                    </button>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto slim-scroll pr-1">
                {activeLocalPlaylist.tracks.map((t, idx) => (
                  <div
                    key={`${t.id || t.video_id}-${idx}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#D4BE98]/10 bg-[#141617]/55 px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => playCollection(activeLocalPlaylist.tracks, idx, false)}
                      className="flex flex-1 items-center gap-3 min-w-0 text-left"
                    >
                      <span className="w-5 font-mono-tech text-[10px] text-[#9B8B70]">
                        {idx + 1}
                      </span>
                      <img
                        src={t.thumbnail || ""}
                        alt=""
                        className="h-9 w-9 rounded object-cover bg-[#1B1E20]"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[#D4BE98]">{t.title}</div>
                        <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
                          {t.artist}
                        </div>
                      </div>
                    </button>
                    {t.id && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.removeTrackFromPlaylist(activeLocalPlaylist.id, t.id!);
                          await refreshLibrary();
                        }}
                        className="rounded p-1 text-[#9B8B70] hover:text-[#E78A4E]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                {activeLocalPlaylist.tracks.length === 0 && (
                  <div className="py-10 text-center font-mono-tech text-xs text-[#9B8B70]">
                    EMPTY PLAYLIST // USE SEARCH TO ADD TRACKS
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Persistent Limusic Bottom PlayerBar */}
      <footer className="dot-matrix-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5">
        <button
          type="button"
          onClick={() => setDeckOpen(true)}
          className="flex items-center gap-3 min-w-0 max-w-[260px] text-left group"
          title="Open Now Playing Deck"
        >
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-[#D4BE98]/20 bg-[#141617]">
            {nowPlayingThumb ? (
              <img src={nowPlayingThumb} alt="" className="h-full w-full object-cover" />
            ) : (
              <Disc3 className="m-auto mt-2.5 h-5 w-5 text-[#E78A4E]" />
            )}
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-[#D4BE98] group-hover:text-[#E78A4E]">
              {nowPlayingTitle}
            </div>
            <div className="truncate font-mono-tech text-[10px] text-[#9B8B70]">
              {nowPlayingArtist}
            </div>
          </div>
        </button>

        <div className="flex flex-1 flex-col items-center max-w-md min-w-[220px]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleShuffle}
              className={`p-1 ${shuffle ? "text-[#E78A4E]" : "text-[#9B8B70] hover:text-[#D4BE98]"}`}
            >
              <Shuffle className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={prevTrack}
              className="p-1 text-[#D4BE98] hover:text-[#E78A4E]"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E78A4E] text-[#141617]"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={nextTrack}
              className="p-1 text-[#D4BE98] hover:text-[#E78A4E]"
            >
              <SkipForward className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={cycleRepeat}
              className={`p-1 ${
                repeatMode !== "off" ? "text-[#E78A4E]" : "text-[#9B8B70] hover:text-[#D4BE98]"
              }`}
            >
              {repeatMode === "one" ? (
                <Repeat1 className="h-3.5 w-3.5" />
              ) : (
                <Repeat className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          {!isSynthMode && (
            <div className="mt-1 flex w-full items-center gap-2 font-mono-tech text-[10px] text-[#9B8B70]">
              <span>{formatTime(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={Math.min(currentTime, duration || 100)}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="h-1 flex-1 accent-[#E78A4E] cursor-pointer"
              />
              <span>{duration ? formatTime(duration) : currentTrack?.duration || "0:00"}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleMute}
            className="text-[#9B8B70] hover:text-[#D4BE98]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={muted ? 0 : volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="hidden sm:block h-1 w-20 accent-[#E78A4E] cursor-pointer"
          />
          <button
            type="button"
            onClick={() => setDeckOpen(true)}
            className="rounded-full border border-[#D4BE98]/20 px-3 py-1 font-mono-tech text-[10px] text-[#D4BE98] hover:border-[#E78A4E] hover:text-[#E78A4E]"
          >
            NOW PLAYING
          </button>
        </div>
      </footer>

      {/* Add-To-Playlist Modal */}
      {addTargetTrack && (
        <div
          onClick={() => setAddTargetTrack(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#D4BE98]/20 bg-[#191C1E] p-4"
          >
            <div className="font-dot text-sm text-[#D4BE98] mb-3">ADD TO PLAYLIST</div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto slim-scroll">
              {(library?.playlists || []).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={async () => {
                    await api.addTrackToPlaylist(p.id, addTargetTrack);
                    await refreshLibrary();
                    setAddTargetTrack(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-[#D4BE98]/14 bg-[#141617]/70 px-3 py-2 text-left text-xs text-[#D4BE98] hover:border-[#E78A4E]"
                >
                  <span>{p.name}</span>
                  <Check className="h-3.5 w-3.5 text-[#E78A4E]" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
