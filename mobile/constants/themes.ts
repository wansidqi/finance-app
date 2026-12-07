import { Uniwind } from "uniwind";
import { mix } from "./color-utils";
import { DEFAULT_PALETTE, palette, type Palette } from "./palette";

export type ThemeId = "teal" | "indigo" | "forest" | "plum" | "graphite" | "mono" | "mono-light" | "blush" | "custom";

/** The four colours a user picks; everything else is derived from them. */
export type CustomTheme = { background: string; accent: string; vein: string; text: string };

export const DEFAULT_CUSTOM: CustomTheme = { background: "#061a1e", accent: "#2a9aa0", vein: "#e0a94a", text: "#eaf4f2" };

export function parseCustom(raw: string | null | undefined): CustomTheme {
  try {
    const o = JSON.parse(raw ?? "");
    const hex = /^#[0-9a-f]{6}$/;
    if ([o.background, o.accent, o.vein, o.text].every((v) => typeof v === "string" && hex.test(v))) return o;
  } catch {}
  return DEFAULT_CUSTOM;
}

export function buildCustomColors(c: CustomTheme): ThemeColors {
  const { background: bg, accent, vein, text } = c;
  const inkSoft = mix(text, bg, 0.32);
  return {
    ground: bg, groundHi: mix(bg, accent, 0.22), plate: mix(bg, accent, 0.14), plateHi: mix(bg, accent, 0.28),
    inkBright: text, ink: mix(text, bg, 0.1), inkSoft, inkFaint: mix(text, bg, 0.42),
    verdigris: accent, verdigrisLt: mix(accent, "#ffffff", 0.35), verdigrisDeep: mix(accent, bg, 0.45),
    gold: vein, goldDeep: mix(vein, "#000000", 0.2), trackOff: mix(accent, inkSoft, 0.3),
    barPlainFrom: mix(accent, bg, 0.3), barPlainTo: mix(accent, text, 0.35), barOkFrom: mix(accent, bg, 0.1),
  };
}

type ThemeColors = Pick<
  Palette,
  | "ground" | "groundHi" | "plate" | "plateHi"
  | "inkBright" | "ink" | "inkSoft" | "inkFaint"
  | "verdigris" | "verdigrisLt" | "verdigrisDeep"
  | "gold" | "goldDeep" | "trackOff"
  | "barPlainFrom" | "barPlainTo" | "barOkFrom"
>;

export type Theme = { id: ThemeId; name: string; hint: string; colors: ThemeColors };

const pick = (p: Palette): ThemeColors => ({
  ground: p.ground, groundHi: p.groundHi, plate: p.plate, plateHi: p.plateHi,
  inkBright: p.inkBright, ink: p.ink, inkSoft: p.inkSoft, inkFaint: p.inkFaint,
  verdigris: p.verdigris, verdigrisLt: p.verdigrisLt, verdigrisDeep: p.verdigrisDeep,
  gold: p.gold, goldDeep: p.goldDeep, trackOff: p.trackOff,
  barPlainFrom: p.barPlainFrom, barPlainTo: p.barPlainTo, barOkFrom: p.barOkFrom,
});

export const THEMES: Theme[] = [
  { id: "teal", name: "Kintsugi Teal", hint: "Marbled teal with gold veins", colors: pick(DEFAULT_PALETTE) },
  {
    id: "indigo", name: "Midnight Indigo", hint: "Deep blue with periwinkle accents",
    colors: {
      ground: "#0b0e22", groundHi: "#151a3a", plate: "#131838", plateHi: "#1d2450",
      inkBright: "#eef0fb", ink: "#d6daf0", inkSoft: "#aab1d6", inkFaint: "#959cc4",
      verdigris: "#5a6be0", verdigrisLt: "#8fa0ff", verdigrisDeep: "#3a46a0",
      gold: "#e0a94a", goldDeep: "#b8832f", trackOff: "#5a6396",
      barPlainFrom: "#4a56a0", barPlainTo: "#7f8ccc", barOkFrom: "#4452c0",
    },
  },
  {
    id: "forest", name: "Deep Forest", hint: "Dark green with soft mint",
    colors: {
      ground: "#0a1a10", groundHi: "#12301d", plate: "#112a1a", plateHi: "#194028",
      inkBright: "#eaf5ec", ink: "#d3e6d7", inkSoft: "#a6c4ab", inkFaint: "#90b296",
      verdigris: "#3aa05a", verdigrisLt: "#7fdc9a", verdigrisDeep: "#1f6a37",
      gold: "#d9b24a", goldDeep: "#b08a2f", trackOff: "#52825d",
      barPlainFrom: "#428050", barPlainTo: "#78b585", barOkFrom: "#258a4a",
    },
  },
  {
    id: "plum", name: "Royal Plum", hint: "Dark aubergine with orchid accents",
    colors: {
      ground: "#1a0c1e", groundHi: "#2c1633", plate: "#2a1530", plateHi: "#3b1f44",
      inkBright: "#f6eaf6", ink: "#e6d3e6", inkSoft: "#c4a3c4", inkFaint: "#b08fb0",
      verdigris: "#a04aa8", verdigrisLt: "#dc8be0", verdigrisDeep: "#6a2a70",
      gold: "#e0a94a", goldDeep: "#b8832f", trackOff: "#84508a",
      barPlainFrom: "#804a86", barPlainTo: "#b585ba", barOkFrom: "#a03fb0",
    },
  },
  {
    id: "graphite", name: "Graphite", hint: "Neutral charcoal with steel blue",
    colors: {
      ground: "#0f1113", groundHi: "#1b1e22", plate: "#191c20", plateHi: "#25292f",
      inkBright: "#f0f2f4", ink: "#dadde1", inkSoft: "#a9afb6", inkFaint: "#939aa2",
      verdigris: "#5b8fb0", verdigrisLt: "#8fc4e6", verdigrisDeep: "#35607c",
      gold: "#e0a94a", goldDeep: "#b8832f", trackOff: "#5b6670",
      barPlainFrom: "#4f7088", barPlainTo: "#86a9c2", barOkFrom: "#3f86b0",
    },
  },
  {
    id: "mono", name: "Black & White (Dark)", hint: "Pure black with white and grey",
    colors: {
      ground: "#000000", groundHi: "#161616", plate: "#0d0d0d", plateHi: "#1f1f1f",
      inkBright: "#ffffff", ink: "#e6e6e6", inkSoft: "#b3b3b3", inkFaint: "#9a9a9a",
      verdigris: "#cfcfcf", verdigrisLt: "#ffffff", verdigrisDeep: "#6e6e6e",
      gold: "#d9d9d9", goldDeep: "#9a9a9a", trackOff: "#6b6b6b",
      barPlainFrom: "#6a6a6a", barPlainTo: "#d0d0d0", barOkFrom: "#9e9e9e",
    },
  },
  {
    id: "mono-light", name: "Black & White (Light)", hint: "White paper with black ink",
    colors: {
      ground: "#ffffff", groundHi: "#efefef", plate: "#f5f5f5", plateHi: "#e4e4e4",
      inkBright: "#000000", ink: "#1a1a1a", inkSoft: "#4a4a4a", inkFaint: "#5f5f5f",
      verdigris: "#262626", verdigrisLt: "#000000", verdigrisDeep: "#d2d2d2",
      gold: "#333333", goldDeep: "#7a7a7a", trackOff: "#8a8a8a",
      barPlainFrom: "#9a9a9a", barPlainTo: "#4a4a4a", barOkFrom: "#6a6a6a",
    },
  },
  {
    // fa.nance palette: Cream #F9F5F0, Blush #EBCDD5, Rose #C99EAC, Sage #B9C8B0, Cocoa #51434A.
    // Light theme: rose is the accent, sage replaces gold, cocoa is the ink.
    id: "blush", name: "Blush Rose", hint: "Cream paper with rose, sage and cocoa",
    colors: {
      ground: "#f9f5f0", groundHi: "#f3e7e6", plate: "#f4e9e8", plateHi: "#ebcdd5",
      inkBright: "#3d3036", ink: "#51434a", inkSoft: "#6e5d65", inkFaint: "#75636b",
      verdigris: "#c99eac", verdigrisLt: "#9c6176", verdigrisDeep: "#ebcdd5",
      gold: "#8fa585", goldDeep: "#6f8866", trackOff: "#a58b96",
      barPlainFrom: "#dcb7c3", barPlainTo: "#c99eac", barOkFrom: "#e3bfcb",
    },
  },
];

export const DEFAULT_THEME_ID: ThemeId = "teal";

export function getTheme(id: string | null | undefined, custom: CustomTheme = DEFAULT_CUSTOM): Theme {
  if (id === "custom") {
    return { id: "custom", name: "Custom", hint: "Your own colours", colors: buildCustomColors(custom) };
  }
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function darken(hex: string, factor: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * factor);
  return `rgba(${ch(16)},${ch(8)},${ch(0)},0.74)`;
}

/**
 * Writes a theme into the live JS palette and the Tailwind (uniwind) CSS
 * variables behind className colours. Components must re-render afterwards.
 */
/** True when the theme's background is light (drives status bar and navigation theme). */
export function isLightColor(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6;
}

/**
 * Writes a theme into the live JS palette. Pure mutation, safe during render.
 * Follow with `syncCssVariables()` from an effect, never from render.
 */
export function applyPalette(id: string | null | undefined, custom?: CustomTheme): Theme {
  const theme = getTheme(id, custom);
  const c = theme.colors;
  const light = isLightColor(c.ground);
  Object.assign(palette, DEFAULT_PALETTE, c, {
    cash: c.verdigris,
    goldAsset: c.gold,
    crypto: c.verdigrisLt,
    hairline: rgba(c.gold, 0.3),
    hairlineSoft: rgba(c.gold, 0.16),
    scrim: light ? "rgba(0,0,0,0.5)" : darken(c.ground, 0.5),
  });
  return theme;
}

/**
 * Pushes the live palette into the Tailwind (uniwind) CSS variables behind
 * className colours. Notifies subscribed components, so call it from an effect
 * (calling during render triggers "cannot update a component while rendering").
 */
export function syncCssVariables(): void {
  Uniwind.updateCSSVariables(Uniwind.currentTheme, {
    "--color-ground": palette.ground,
    "--color-ground-hi": palette.groundHi,
    "--color-plate": palette.plate,
    "--color-plate-hi": palette.plateHi,
    "--color-ink-bright": palette.inkBright,
    "--color-ink": palette.ink,
    "--color-ink-soft": palette.inkSoft,
    "--color-ink-faint": palette.inkFaint,
    "--color-verdigris": palette.verdigris,
    "--color-verdigris-lt": palette.verdigrisLt,
    "--color-verdigris-deep": palette.verdigrisDeep,
    "--color-gold": palette.gold,
    "--color-cash": palette.cash,
    "--color-gold-asset": palette.goldAsset,
    "--color-crypto": palette.crypto,
  });
}
