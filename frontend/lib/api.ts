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
} from "./types";

function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== "undefined" && window.location.port !== "3000") {
    return window.location.origin;
  }
  return "http://127.0.0.1:8000";
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiBase()}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`API ${res.status}: ${text || res.statusText}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getDashboard: (refresh = false) =>
    request<DashboardData>(`/api/dashboard${refresh ? "?refresh=true" : ""}`),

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

  // Limusic API
  getMusicAuthStatus: () => request<MusicAuthStatus>("/api/music/auth/status"),
  loginMusicGoogle: () =>
    request<{ status: string; connected: boolean; message: string }>("/api/music/auth/login", {
      method: "POST",
    }),
  logoutMusicGoogle: () =>
    request<{ status: string; connected: boolean }>("/api/music/auth/logout", {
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
  getMusicLibrary: (refresh = false) =>
    request<MusicLibraryResponse>(`/api/music/library${refresh ? "?refresh=true" : ""}`),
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
