// NitroUI port: uniwind is not available; syncCssVariables is a no-op until
// the nitrowind/@nucss styling decision lands (see MIGRATION_PLAN.md Phase 5).
// The JS palette (applyPalette) is live and drives all ported code today.
import { mix } from "./color-utils";
import { DEFAULT_PALETTE, palette, type Palette } from "./palette";

export type ThemeId = "teal" | "cosmos" | "mono" | "mono-light" | "blush" | "custom";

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
    // Blue Cosmos palette (petals, sampled): Prussian Blue is the main accent,
    // Teal Twilight the light accent, over Midnight Blue grounds; Powder/Iceberg
    // inks, Sapphire/Cobalt echoes in the deep fills, flower-centre gold kept
    // as the warm vein.
    id: "cosmos", name: "Blue Cosmos", hint: "Prussian blue with teal twilight and aqua petals",
    colors: {
      ground: "#071a24", groundHi: "#0d2a3c", plate: "#0b2836", plateHi: "#12384c",
      inkBright: "#f0f7f7", ink: "#d5e8ec", inkSoft: "#a3c3ce", inkFaint: "#84a9b8",
      verdigris: "#136c8f", verdigrisLt: "#6fc7c0", verdigrisDeep: "#0a3d54",
      gold: "#d89e3b", goldDeep: "#a87424", trackOff: "#4a7285",
      barPlainFrom: "#274e75", barPlainTo: "#5e9bb8", barOkFrom: "#17708f",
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
  // TODO(phase-5): push palette into nitrowind/@nucss CSS variables once the
  // styling system is chosen. Until then className colours are not live;
  // components read the JS `palette` object directly (applyPalette above).
  void palette;
}
