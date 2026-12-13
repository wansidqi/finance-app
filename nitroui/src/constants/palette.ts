// JS-side mirror of the tokens in global.css, for places that need raw values
// (icons, gradients, SVG, animated styles, StatusBar). Keep the two in sync.
// World: Kintsugi Teal (marbled teal with gold veins).
import { mix } from "./color-utils";
const TEAL = {
  ground: "#061a1e",
  groundHi: "#0b2d33",
  plate: "#0c2a30",
  plateHi: "#123b43",
  inkBright: "#eaf4f2",
  ink: "#d3e4e2",
  inkSoft: "#a3c2c0",
  inkFaint: "#8fb0ae",
  verdigris: "#2a9aa0",
  verdigrisLt: "#5fd0c8",
  verdigrisDeep: "#14666b",
  gold: "#e0a94a",
  goldDeep: "#b8832f",
  copper: "#b5652f",
  ember: "#ee9a6e",
  cash: "#2a9aa0",
  goldAsset: "#e0a94a",
  crypto: "#5fd0c8",
  stock: "#d08650",
  /** Switch off-track and other control fills that must hold 3:1 on ground and plates. */
  trackOff: "#4f7f86",
  /**
   * Donut-chart track ring: inkFaint (#8fb0ae) at 35% over plate (#0c2a30),
   * blended = #3a595c (0.35*inkFaint + 0.65*plate per channel). Contrast is
   * deliberately decorative-only: 1.99:1 against plate, 2.35:1 against ground
   * (computed WCAG ratio) — a muted background ring behind the value arcs,
   * never a text/controlFG colour.
   */
  donutTrack: "#3a595c",
  /** Engraved bar ramps (>= 3:1 against ground). */
  barPlainFrom: "#3f7f86",
  barPlainTo: "#6fb0b4",
  barOkFrom: "#1f8494",
  /** 1px silver hairlines and top highlights on plates (low alpha). */
  hairline: "rgba(224,169,74,0.30)",
  hairlineSoft: "rgba(224,169,74,0.16)",
  highlight: "rgba(255,236,200,0.14)",
  scrim: "rgba(2,12,14,0.74)",
} as const;

export type Palette = { -readonly [K in keyof typeof TEAL]: string };

/**
 * Live palette. Mutated in place by `applyTheme` (constants/themes.ts); screens
 * read it at render time, so the app tree is remounted after a theme change.
 */
export const palette: Palette = { ...TEAL };

/** Default (Kintsugi Teal) values, the base every theme overrides. */
export const DEFAULT_PALETTE: Readonly<Palette> = TEAL;

/**
 * Data color for an asset category; falls back to inkSoft for unknown ones.
 *
 * CASH is lightened 6% toward white here (not via the `cash` token, which
 * applyPalette resets from the theme's verdigris): #2a9aa0 on plate #0c2a30
 * computes to 4.48:1 (WCAG), below the 4.6:1 floor; mix(cash, #ffffff, 0.06)
 * = #37a0a6 computes to 4.85:1 on plate.
 */
export function categoryColor(category: string): string {
  switch (category) {
    case "CASH":
      return mix(palette.cash, "#ffffff", 0.06);
    case "GOLD":
      return palette.goldAsset;
    case "CRYPTO":
      return palette.crypto;
    case "STOCK":
      return palette.stock;
    default:
      return palette.inkSoft;
  }
}

/** Font family names (loaded in app/_layout.tsx). */
export const fonts = {
  display: "Sora_600SemiBold",
  regular: "PlusJakartaSans_400Regular",
  medium: "PlusJakartaSans_500Medium",
  semibold: "PlusJakartaSans_600SemiBold",
  bold: "PlusJakartaSans_700Bold",
} as const;

/** Content inset from the left edge: screen margin; content and header share it. */
export const SPINE_X = 24;
export const CONTENT_INSET = 20;
