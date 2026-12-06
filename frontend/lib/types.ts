export type ViewMode = "overview" | "coursework" | "hobbies" | "reminders" | "music";

export interface AuthStatus {
  connected: boolean;
  email: string | null;
  scopes: string[];
  credentials_configured: boolean;
  project_id?: string | null;
  auth_in_progress: boolean;
  last_error: string | null;
}

export interface CalendarEvent {
  id: number;
  title: string;
  date: string; // YYYY-MM-DD
  time?: string | null;
  end_time?: string | null;
  category: "lecture" | "exam" | "deadline" | "personal" | string;
  location?: string | null;
  description?: string | null;
  /** Timetable: repeats on this weekday every week (until repeat_until, if set). */
  repeat_weekly?: boolean;
  repeat_until?: string | null;
  /** For a weekly event shown on a later week: the date of the first one. */
  series_date?: string | null;
  created_at: string;
}

export interface ReminderItem {
  id: number;
  title: string;
  date: string; // YYYY-MM-DD
  time?: string | null;
  priority: "normal" | "urgent" | string;
  completed: boolean;
  source: "manual" | "gmail" | string;
  source_ref?: string | null;
  notes?: string | null;
  /** Comes back every week on the same day and time. */
  repeat_weekly?: boolean;
  created_at: string;
}

export interface HobbyTask {
  id: string;
  title: string;
  done: boolean;
}

export interface HobbyItem {
  id: number;
  name: string;
  category: string;
  streak: number;
  target_per_week: number;
  completed_today: boolean;
  last_logged_date?: string | null;
  status: "active" | "backlog" | "completed" | string;
  notes?: string | null;
  tasks: HobbyTask[];
  created_at: string;
  done_this_week?: number;
  recent_days?: string[];
}

export interface CourseItem {
  id: string;
  name: string;
  section: string;
  room: string;
  description_heading: string;
  alternate_link: string;
  course_state: string;
}

export interface AssignmentItem {
  id: string;
  course_id: string;
  course_name: string;
  title: string;
  description: string;
  due_iso: string | null;
  due_date: string | null;
  due_time: string | null;
  max_points: number | null;
  work_type: string;
  submission_state: string;
  is_submitted: boolean;
  late: boolean;
  alternate_link: string;
  is_upcoming: boolean;
}

export interface CourseNote {
  course_id: string;
  course_name: string;
  content: string;
  updated_at: string;
}

export interface CollegeEmail {
  id: string;
  thread_id: string;
  subject: string;
  from: string;
  date: string;
  iso_date: string | null;
  snippet: string;
  unread: boolean;
}

export interface DashboardData {
  today: string;
  auth: AuthStatus;
  events: CalendarEvent[];
  reminders: ReminderItem[];
  today_reminders: ReminderItem[];
  hobbies: HobbyItem[];
  courses: CourseItem[];
  course_notes: CourseNote[];
  assignments: AssignmentItem[];
  earliest_assignment: AssignmentItem | null;
  emails: CollegeEmail[];
  counts: {
    courses: number;
    pending_assignments: number;
    hobbies: number;
    active_reminders: number;
    college_emails: number;
  };
  errors: {
    courses: string | null;
    assignments: string | null;
    emails: string | null;
  };
  error_links?: {
    courses: string | null;
    assignments: string | null;
    emails: string | null;
  };
}

// Music Types
export interface MusicTrack {
  id?: number;
  kind?: string;
  video_id: string | null;
  browse_id?: string | null;
  playlist_id?: string | null;
  title: string;
  artist: string;
  album?: string;
  duration?: string;
  thumbnail?: string;
  subtitle?: string;
  synth_preset?: "lofi" | "rain" | "gamma" | "brown" | "tape";
}

export interface MusicShelf {
  title: string;
  items: MusicTrack[];
}

export interface MusicChip {
  label: string;
  params: string;
  selected?: boolean;
}

export interface MusicHomeResponse {
  chips: MusicChip[];
  shelves: MusicShelf[];
  offline?: boolean;
}

export interface MusicSearchResponse {
  query: string;
  top_result: MusicTrack | null;
  shelves: MusicShelf[];
  error?: string;
}

export interface MusicCollectionResponse {
  browse_id: string;
  title: string;
  subtitle: string;
  thumbnail: string;
  tracks: MusicTrack[];
  error?: string;
}

export interface MusicPlaylist {
  id: number;
  name: string;
  description: string;
  cover_url: string;
  pinned: boolean;
  tracks: MusicTrack[];
}

export interface MusicHistoryItem extends MusicTrack {
  played_seconds: number;
  played_at: string;
}

export interface MusicAuthStatus {
  connected: boolean;
  channel_title: string | null;
  account_handle?: string | null;
  account_photo?: string | null;
  credentials_configured: boolean;
  project_id?: string | null;
  auth_in_progress: boolean;
  last_error: string | null;
  enable_api_url?: string | null;
}

export interface RemoteYTPlaylist {
  browse_id: string;
  playlist_id: string;
  name: string;
  description: string;
  track_count: number;
  cover_url: string;
}

export interface MusicLibraryResponse {
  yt_auth?: MusicAuthStatus;
  yt_playlists?: RemoteYTPlaylist[];
  yt_likes?: MusicTrack[];
  playlists: MusicPlaylist[];
  likes: Array<MusicTrack & { liked_at: string }>;
  history: MusicHistoryItem[];
  stats: {
    total_plays: number;
    total_minutes: number;
    liked_count: number;
    top_artists: Array<{ artist: string; plays: number }>;
  };
}

export interface MusicLyricLine {
  time_ms: number;
  text: string;
}

export interface MusicLyricsResponse {
  synced: MusicLyricLine[];
  plain: string;
  track_name?: string;
  artist_name?: string;
  source: string;
}

export interface SetupStatus {
  client_configured: boolean;
  client_source: "imported" | "legacy-file" | null;
  client_id_hint: string | null;
  project_id: string | null;
  google_connected: boolean;
  google_email: string | null;
  google_last_error?: string | null;
  youtube_connected: boolean;
  youtube_channel: string | null;
}
