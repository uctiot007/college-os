import { THEMES, isHexColor } from "./themes";

export type SettingValue = string | number | boolean | string[];

interface Base<T> {
  key: string;
  title: string;
  description: string;
  category: SettingsCategory;
  default: T;
}

export type SettingDef =
  | (Base<string> & { type: "enum"; options: { value: string; label: string }[] })
  | (Base<boolean> & { type: "boolean" })
  | (Base<string> & { type: "string"; placeholder?: string; maxLength?: number })
  | (Base<string> & { type: "color" })
  | (Base<number> & { type: "number"; min: number; max: number })
  | (Base<string[]> & { type: "multi"; options: { value: string; label: string }[] });

export type SettingsCategory = "Appearance" | "Overview" | "Music" | "Mail" | "Privacy";

export const CATEGORIES: SettingsCategory[] = ["Appearance", "Overview", "Music", "Mail", "Privacy"];

/**
 * Every user preference, VS Code style: a dotted key, a default and a description.
 * Stored locally in this browser profile only. Mail settings are also sent to the local
 * backend because it runs the Gmail search.
 */
export const SETTINGS: SettingDef[] = [
  {
    key: "workbench.colorTheme",
    title: "Color Theme",
    description: "The colour theme for the whole app. Try Cmd/Ctrl+K → \"Color Theme\" to preview live.",
    category: "Appearance",
    type: "enum",
    default: "terminal",
    options: THEMES.map((t) => ({ value: t.id, label: t.label })),
  },
  {
    key: "workbench.uiStyle",
    title: "UI Style",
    description: "Terminal is the experimental dense, square-edged, data-first look. Classic is the original rounded cards.",
    category: "Appearance",
    type: "enum",
    default: "terminal",
    options: [
      { value: "terminal", label: "Terminal" },
      { value: "classic", label: "Classic" },
    ],
  },
  {
    key: "workbench.accentColor",
    title: "Accent Color Override",
    description: "Replace the theme's accent with your own colour (hex, e.g. #4ade80). Leave empty to use the theme's.",
    category: "Appearance",
    type: "color",
    default: "",
  },
  {
    key: "workbench.headingFont",
    title: "Heading Font",
    description: "Dot-matrix glyphs (NothingOS style), clean sans, or monospace for titles.",
    category: "Appearance",
    type: "enum",
    default: "dot",
    options: [
      { value: "dot", label: "Dot matrix" },
      { value: "sans", label: "Sans" },
      { value: "mono", label: "Mono" },
    ],
  },
  {
    key: "workbench.background",
    title: "Background",
    description: "The canvas behind everything.",
    category: "Appearance",
    type: "enum",
    default: "dots",
    options: [
      { value: "dots", label: "Dot matrix" },
      { value: "grid", label: "Grid" },
      { value: "plain", label: "Plain" },
    ],
  },
  {
    key: "workbench.motion",
    title: "Motion",
    description: "Floating cards, drifting glow and graph physics. Reduced keeps the graph still.",
    category: "Appearance",
    type: "enum",
    default: "full",
    options: [
      { value: "full", label: "Full" },
      { value: "reduced", label: "Reduced" },
      { value: "off", label: "Off" },
    ],
  },
  {
    key: "workbench.cornerStyle",
    title: "Corner Style",
    description: "Round like NothingOS widgets, soft, or sharp.",
    category: "Appearance",
    type: "enum",
    default: "round",
    options: [
      { value: "round", label: "Round" },
      { value: "soft", label: "Soft" },
      { value: "sharp", label: "Sharp" },
    ],
  },
  {
    key: "workbench.glass",
    title: "Glass Blur",
    description: "Frosted-glass blur on cards. Turn off on slower laptops.",
    category: "Appearance",
    type: "boolean",
    default: true,
  },
  {
    key: "workbench.density",
    title: "Density",
    description: "Spacing inside cards.",
    category: "Appearance",
    type: "enum",
    default: "comfortable",
    options: [
      { value: "comfortable", label: "Comfortable" },
      { value: "compact", label: "Compact" },
    ],
  },
  {
    key: "overview.layout",
    title: "Overview Layout",
    description: "Constellation shows your semester as a floating, Obsidian-style graph. Classic is the original card stack.",
    category: "Overview",
    type: "enum",
    default: "constellation",
    options: [
      { value: "constellation", label: "Constellation" },
      { value: "classic", label: "Classic" },
    ],
  },
  {
    key: "overview.graphNodes",
    title: "Graph Shows",
    description: "Which things appear as nodes in the constellation.",
    category: "Overview",
    type: "multi",
    default: ["courses", "assignments", "reminders", "hobbies", "events"],
    options: [
      { value: "courses", label: "Courses" },
      { value: "assignments", label: "Assignments" },
      { value: "reminders", label: "Reminders" },
      { value: "hobbies", label: "Hobbies" },
      { value: "events", label: "Events (next 14 days)" },
    ],
  },
  {
    key: "overview.graphLabels",
    title: "Graph Labels",
    description: "Show labels on every node, or only when hovering.",
    category: "Overview",
    type: "enum",
    default: "smart",
    options: [
      { value: "smart", label: "Smart (big nodes + hover)" },
      { value: "all", label: "All" },
      { value: "hover", label: "Hover only" },
    ],
  },
  {
    key: "overview.showTicker",
    title: "Deadline Ticker",
    description: "The scrolling strip under the calendar with your next deadline.",
    category: "Overview",
    type: "boolean",
    default: true,
  },
  {
    key: "overview.greetingName",
    title: "Your Name",
    description: "Used in the greeting on the overview. Stays on this device.",
    category: "Overview",
    type: "string",
    default: "",
    placeholder: "e.g. Akshat",
    maxLength: 40,
  },
  {
    key: "overview.clockFormat",
    title: "Clock Format",
    description: "24-hour or 12-hour clock in the header.",
    category: "Overview",
    type: "enum",
    default: "24h",
    options: [
      { value: "24h", label: "24-hour" },
      { value: "12h", label: "12-hour" },
    ],
  },
  {
    key: "music.lyricsPreview",
    title: "Lyrics Under the Disc",
    description: "Show the current and upcoming synced lyric lines under the rotating player.",
    category: "Music",
    type: "boolean",
    default: true,
  },
  {
    key: "music.lyricsPreviewLines",
    title: "Upcoming Lyric Lines",
    description: "How many upcoming lines to show after the current one.",
    category: "Music",
    type: "number",
    default: 2,
    min: 1,
    max: 3,
  },
  {
    key: "music.visualizer",
    title: "Visualizer",
    description: "The dot-matrix audio visualizer under the disc.",
    category: "Music",
    type: "boolean",
    default: true,
  },
  {
    key: "mail.query",
    title: "College Mail Filter",
    description: "Gmail search used to pick college mail. Leave empty for the default subject keywords.",
    category: "Mail",
    type: "string",
    default: "",
    placeholder: "subject:(assignment OR exam OR quiz) newer_than:30d",
    maxLength: 500,
  },
  {
    key: "mail.collegeDomain",
    title: "College Email Domain",
    description: "Only show mail from this domain, e.g. iitb.ac.in. Leave empty for any sender.",
    category: "Mail",
    type: "string",
    default: "",
    placeholder: "yourcollege.edu",
    maxLength: 120,
  },
  {
    key: "privacy.shield",
    title: "Shield (Ad & Tracker Blocking)",
    description:
      "Brave-style blocking with EasyList/EasyPrivacy filter lists (desktop app only). Note: YouTube's terms don't allow blocking its embedded ads.",
    category: "Privacy",
    type: "boolean",
    default: true,
  },
];

export type SettingsState = Record<string, SettingValue>;

export const DEFAULT_SETTINGS: SettingsState = Object.fromEntries(SETTINGS.map((s) => [s.key, s.default]));

export function getDef(key: string): SettingDef | undefined {
  return SETTINGS.find((s) => s.key === key);
}

/** Validate one value against its definition; returns the cleaned value or undefined. */
export function coerce(def: SettingDef, value: unknown): SettingValue | undefined {
  switch (def.type) {
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "enum":
      return typeof value === "string" && def.options.some((o) => o.value === value) ? value : undefined;
    case "string":
      return typeof value === "string" ? value.slice(0, def.maxLength ?? 500) : undefined;
    case "color":
      return value === "" || isHexColor(value) ? (value as string).trim() : undefined;
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? Math.min(def.max, Math.max(def.min, Math.round(value)))
        : undefined;
    case "multi":
      return Array.isArray(value)
        ? value.filter((v): v is string => typeof v === "string" && def.options.some((o) => o.value === v))
        : undefined;
  }
}

/** Parse user-edited JSON (from the JSON editor or an imported file). */
export function parseSettingsJson(text: string): { settings?: SettingsState; errors: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { errors: [`Invalid JSON: ${(e as Error).message}`] };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { errors: ["Expected a JSON object."] };
  const errors: string[] = [];
  const out: SettingsState = { ...DEFAULT_SETTINGS };
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const def = getDef(key);
    if (!def) {
      errors.push(`Unknown setting "${key}"`);
      continue;
    }
    const clean = coerce(def, value);
    if (clean === undefined) errors.push(`Invalid value for "${key}"`);
    else out[key] = clean;
  }
  return { settings: errors.length ? undefined : out, errors };
}

/** Only the settings that differ from defaults, like VS Code's settings.json. */
export function toUserJson(state: SettingsState): string {
  const diff: Record<string, SettingValue> = {};
  for (const def of SETTINGS) {
    const v = state[def.key];
    if (JSON.stringify(v) !== JSON.stringify(def.default)) diff[def.key] = v;
  }
  return JSON.stringify(diff, null, 2);
}
