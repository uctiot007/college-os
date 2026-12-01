export type ViewMode = "overview" | "coursework" | "hobbies" | "reminders" | "music";

export interface AuthStatus {
  connected: boolean;
  email: string | null;
  scopes: string[];
  credentials_configured: boolean;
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
}
