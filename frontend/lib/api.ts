import type {
  AuthStatus,
  CalendarEvent,
  CourseNote,
  DashboardData,
  HobbyItem,
  HobbyTask,
  MusicAuthStatus,
  MusicCollectionResponse,
  MusicHomeResponse,
  MusicLibraryResponse,
  MusicLyricsResponse,
  MusicPlaylist,
  MusicSearchResponse,
  MusicTrack,
  ReminderItem,
  SetupStatus,
} from "./types";

export interface ShieldStatus {
  enabled: boolean;
  mode: "lists" | "fallback" | "off";
  blockedCount: number;
  recent: string[];
}

declare global {
  interface Window {
    collegeOSDesktop?: {
      isDesktop: boolean;
      platform: string;
      getApiToken: () => Promise<string>;
      shield?: {
        status: () => Promise<ShieldStatus>;
        setEnabled: (enabled: boolean) => Promise<ShieldStatus>;
      };
      openExternal?: (url: string) => Promise<void>;
      classroom?: {
        open: (url?: string) => Promise<import("@/components/ClassroomLauncher").ClassroomOpenResult>;
      };
    };
  }
}

let tokenPromise: Promise<string> | null = null;

/**
 * The local backend requires a per-launch session token on every call.
 * Desktop: the Electron shell hands it over through the preload bridge.
 * Dev (next dev): set NEXT_PUBLIC_COLLEGE_OS_TOKEN to the value in backend/.api_token.
 */
function getApiToken(): Promise<string> {
  if (!tokenPromise) {
    const bridge = typeof window !== "undefined" ? window.collegeOSDesktop : undefined;
    tokenPromise = bridge?.getApiToken
      ? bridge.getApiToken()
      : Promise.resolve(process.env.NEXT_PUBLIC_COLLEGE_OS_TOKEN || readTokenFromHash());
    tokenPromise.catch(() => {
      tokenPromise = null;
    });
  }
  return tokenPromise;
}

/** Browser testing/dev fallback: http://127.0.0.1:PORT/#token=... (kept out of history). */
function readTokenFromHash(): string {
  if (typeof window === "undefined") return "";
  const m = window.location.hash.match(/token=([a-f0-9]{16,128})/i);
  if (m) {
    try {
      window.sessionStorage.setItem("cos-token", m[1]);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch {
      // ignore
    }
    return m[1];
  }
  try {
    return window.sessionStorage.getItem("cos-token") || "";
  } catch {
    return "";
  }
}

function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== "undefined" && window.location.port !== "3000") {
    return window.location.origin;
  }
  return "http://127.0.0.1:8000";
}

export class ApiError extends Error {
  constructor(public status: number, public detail: string) {
    super(`API ${status}: ${detail}`);
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = await getApiToken();
  const res = await fetch(`${getApiBase()}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-College-OS-Token": token,
      ...(options?.headers || {}),
    },
    cache: "no-store",
    credentials: "omit",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text || res.statusText;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.detail) detail = typeof parsed.detail === "string" ? parsed.detail : JSON.stringify(parsed.detail);
    } catch {
      // not JSON
    }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getDashboard: (refresh = false, localOnly = false) =>
    request<DashboardData>(
      `/api/dashboard${refresh ? "?refresh=true" : localOnly ? "?local_only=true" : ""}`
    ),

  // First-run setup (bring your own Google OAuth client)
  getSetupStatus: () => request<SetupStatus>("/api/setup/status"),
  importOAuthClient: (clientJson: string) =>
    request<SetupStatus>("/api/setup/client", {
      method: "POST",
      body: JSON.stringify({ client_json: clientJson }),
    }),
  removeOAuthClient: () => request<SetupStatus>("/api/setup/client", { method: "DELETE" }),

  // Backend-side personal settings
  putBackendSettings: (payload: { gmail_query: string; college_domain: string }) =>
    request<{ gmail_query: string; college_domain: string }>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  getAuthStatus: () => request<AuthStatus>("/auth/status"),
  loginGoogle: () =>
    request<{ status: string; connected: boolean; message: string }>("/auth/login", {
      method: "POST",
    }),
  logoutGoogle: () =>
    request<{ status: string; connected: boolean; message: string }>("/auth/logout", {
      method: "POST",
    }),
  refreshSync: () =>
    request<{ status: string }>("/api/sync/refresh", { method: "POST" }),

  // Events
  createEvent: (payload: Omit<CalendarEvent, "id" | "created_at">) =>
    request<CalendarEvent>("/api/events", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateEvent: (id: number, payload: Partial<Omit<CalendarEvent, "id" | "created_at">>) =>
    request<CalendarEvent>(`/api/events/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteEvent: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/events/${id}`, {
      method: "DELETE",
    }),

  // Reminders
  createReminder: (payload: Omit<ReminderItem, "id" | "created_at">) =>
    request<ReminderItem>("/api/reminders", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateReminder: (id: number, payload: Partial<Omit<ReminderItem, "id" | "created_at">>) =>
    request<ReminderItem>(`/api/reminders/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  convertReminderToEvent: (id: number) =>
    request<CalendarEvent>(`/api/reminders/${id}/to-event`, {
      method: "POST",
    }),
  deleteReminder: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/reminders/${id}`, {
      method: "DELETE",
    }),

  // Hobbies
  createHobby: (payload: {
    name: string;
    category: string;
    target_per_week: number;
    status: string;
    notes?: string;
    tasks?: HobbyTask[];
  }) =>
    request<HobbyItem>("/api/hobbies", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateHobby: (id: number, payload: Partial<Omit<HobbyItem, "id" | "created_at">>) =>
    request<HobbyItem>(`/api/hobbies/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  checkinHobby: (id: number) =>
    request<HobbyItem>(`/api/hobbies/${id}/checkin`, {
      method: "POST",
    }),
  deleteHobby: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/hobbies/${id}`, {
      method: "DELETE",
    }),

  // Course Notes
  upsertCourseNote: (courseId: string, courseName: string, content: string) =>
    request<CourseNote>(`/api/classroom/notes/${encodeURIComponent(courseId)}`, {
      method: "PUT",
      body: JSON.stringify({ course_name: courseName, content }),
    }),

  // Music. YouTube Music has its own sign-in, separate from the Classroom/Gmail account.
  getMusicAuthStatus: () => request<MusicAuthStatus>("/api/music/auth/status"),
  signInMusicWithCookie: (cookie: string) =>
    request<MusicAuthStatus>("/api/music/auth/cookie", {
      method: "POST",
      body: JSON.stringify({ cookie }),
    }),
  logoutMusic: () =>
    request<MusicAuthStatus>("/api/music/auth/logout", {
      method: "POST",
    }),
  getMusicHome: (params?: string) =>
    request<MusicHomeResponse>(
      `/api/music/home${params ? `?params=${encodeURIComponent(params)}` : ""}`
    ),
  searchMusic: (q: string, filter?: string) =>
    request<MusicSearchResponse>(
      `/api/music/search?q=${encodeURIComponent(q)}${filter ? `&filter=${encodeURIComponent(filter)}` : ""}`
    ),
  getMusicCollection: (browseId: string) =>
    request<MusicCollectionResponse>(`/api/music/collection/${encodeURIComponent(browseId)}`),
  getMusicRadio: (videoId: string) =>
    request<{ video_id: string; tracks: MusicTrack[] }>(
      `/api/music/radio/${encodeURIComponent(videoId)}`
    ),
  getMusicLyrics: (artist: string, title: string) =>
    request<MusicLyricsResponse>(
      `/api/music/lyrics?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}`
    ),
  getMusicLibrary: (refresh = false, cachedOnly = false) =>
    request<MusicLibraryResponse>(
      `/api/music/library${refresh ? "?refresh=true" : cachedOnly ? "?cached_only=true" : ""}`
    ),
  createMusicPlaylist: (payload: { name: string; description?: string; pinned?: boolean }) =>
    request<MusicPlaylist>("/api/music/playlists", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateMusicPlaylist: (id: number, payload: { name?: string; pinned?: boolean }) =>
    request<{ id: number; name: string; pinned: boolean }>(`/api/music/playlists/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteMusicPlaylist: (id: number) =>
    request<{ deleted: boolean }>(`/api/music/playlists/${id}`, {
      method: "DELETE",
    }),
  addTrackToPlaylist: (playlistId: number, track: MusicTrack) =>
    request<{ id: number; video_id: string; title: string }>(
      `/api/music/playlists/${playlistId}/tracks`,
      {
        method: "POST",
        body: JSON.stringify({
          video_id: track.video_id || track.title,
          title: track.title,
          artist: track.artist,
          album: track.album || "",
          duration: track.duration || "",
          thumbnail: track.thumbnail || "",
        }),
      }
    ),
  removeTrackFromPlaylist: (playlistId: number, trackId: number) =>
    request<{ deleted: boolean }>(`/api/music/playlists/${playlistId}/tracks/${trackId}`, {
      method: "DELETE",
    }),
  toggleMusicLike: (track: MusicTrack) =>
    request<{ liked: boolean; video_id: string }>("/api/music/likes/toggle", {
      method: "POST",
      body: JSON.stringify({
        video_id: track.video_id || track.title,
        title: track.title,
        artist: track.artist,
        album: track.album || "",
        duration: track.duration || "",
        thumbnail: track.thumbnail || "",
      }),
    }),
  prepareMusicStream: (videoId: string, alt = false) =>
    request<{ url: string; mime: string; duration: number }>(
      `/api/music/stream/${encodeURIComponent(videoId)}/prepare${alt ? "?alt=true" : ""}`,
      { method: "POST" }
    ),
  prefetchMusicStreams: (videoIds: string[]) =>
    request<{ queued: number }>("/api/music/stream/prefetch", {
      method: "POST",
      body: JSON.stringify({ video_ids: videoIds.slice(0, 5) }),
    }),
  /** Turns a backend path into a full URL (the dev UI runs on another port). */
  absoluteUrl: (path: string) => `${getApiBase()}${path}`,
  logMusicHistory: (track: MusicTrack, playedSeconds = 30) =>
    request<{ logged: boolean; id: number }>("/api/music/history", {
      method: "POST",
      body: JSON.stringify({
        video_id: track.video_id || track.title,
        title: track.title,
        artist: track.artist,
        album: track.album || "",
        duration: track.duration || "",
        thumbnail: track.thumbnail || "",
        played_seconds: playedSeconds,
      }),
    }),
};
