import { DEFAULT_CUSTOM, type CustomTheme } from "@/constants/themes";
import { atom } from "jotai";

// Active colour theme id. Hydrated from `ui_settings` and applied (palette +
// uniwind variables) by the root layout, which also remounts the app tree on
// change because screens read `palette` at render time.
export const themeIdAtom = atom<string>("teal");

export const customThemeAtom = atom<CustomTheme>(DEFAULT_CUSTOM);

// Set by the Theme screen just before a user-initiated change, so the root
// layout knows to reopen that screen after the remount resets navigation.
export const themeReopen = { pending: false };

// Colour of the full-screen veil used to hide the remount during a theme switch.
export const veilColorAtom = atom<string>("#000000");
