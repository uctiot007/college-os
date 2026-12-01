import type {
  AuthStatus,
  CalendarEvent,
  CourseNote,
  DashboardData,
  HobbyItem,
  HobbyTask,
  ReminderItem,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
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
};
