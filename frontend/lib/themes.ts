export interface ColorTheme {
  id: string;
  label: string;
  description: string;
  scheme: "dark" | "light";
  colors: {
    bg: string;
    surface: string;
    surface2: string;
    fg: string;
    muted: string;
    accent: string;
    accentHi: string;
  };
}

/** Built-in colour themes. THEMES[1] is the original college-os palette. */
export const THEMES: ColorTheme[] = [
  {
    id: "terminal",
    label: "Terminal",
    description: "Experimental: amber data on pure black, grey labels, a single red alert accent.",
    scheme: "dark",
    colors: { bg: "#000000", surface: "#070707", surface2: "#101010", fg: "#ffb53d", muted: "#8a8a8a", accent: "#ff2a2a", accentHi: "#ff5252" },
  },
  {
    id: "nothing-ember",
    label: "Nothing Ember",
    description: "The original: warm sand on charcoal with an ember accent.",
    scheme: "dark",
    colors: { bg: "#141617", surface: "#1b1e20", surface2: "#1f2325", fg: "#d4be98", muted: "#9b8b70", accent: "#e78a4e", accentHi: "#f09b63" },
  },
  {
    id: "nothing-red",
    label: "Nothing Red",
    description: "Pure black and white with the signature red dot.",
    scheme: "dark",
    colors: { bg: "#0a0a0a", surface: "#141414", surface2: "#1c1c1c", fg: "#f2f2f2", muted: "#8a8a8a", accent: "#d71921", accentHi: "#ff3b47" },
  },
  {
    id: "nothing-white",
    label: "Nothing White",
    description: "Light mode: paper white, ink black, red accent.",
    scheme: "light",
    colors: { bg: "#f2f2ef", surface: "#ffffff", surface2: "#e9e9e6", fg: "#141414", muted: "#6b6b6b", accent: "#d71921", accentHi: "#e84850" },
  },
  {
    id: "glyph-mono",
    label: "Glyph Mono",
    description: "Monochrome only. Nothing but light and dark.",
    scheme: "dark",
    colors: { bg: "#000000", surface: "#0d0d0d", surface2: "#161616", fg: "#ffffff", muted: "#7a7a7a", accent: "#ffffff", accentHi: "#dddddd" },
  },
  {
    id: "midnight",
    label: "Midnight Lab",
    description: "Cool blue-grey for late-night study.",
    scheme: "dark",
    colors: { bg: "#0e1116", surface: "#151a21", surface2: "#1b222b", fg: "#c9d4e3", muted: "#7d8a9c", accent: "#6cb6ff", accentHi: "#8fc8ff" },
  },
  {
    id: "forest",
    label: "Forest Notes",
    description: "Soft greens, easy on the eyes.",
    scheme: "dark",
    colors: { bg: "#121512", surface: "#181c18", surface2: "#1e231e", fg: "#cfd8c4", muted: "#8a9580", accent: "#a7c080", accentHi: "#bfd39a" },
  },
  {
    id: "sakura",
    label: "Sakura Dusk",
    description: "Plum night with a blossom-pink accent.",
    scheme: "dark",
    colors: { bg: "#17131a", surface: "#1e1922", surface2: "#251f2a", fg: "#e8d6e3", muted: "#9f8a9b", accent: "#f28fad", accentHi: "#f5a9c0" },
  },
];

export function getTheme(id: string): ColorTheme {
  return THEMES.find((t) => t.id === id) ?? THEMES[1];
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value.trim());
}
