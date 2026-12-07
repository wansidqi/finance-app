import { DEFAULT_DOCK_SLOTS } from "@/constants/destinations";
import { atom } from "jotai";

// Destination ids shown in the tab bar, left to right (More is always last).
// Hydrated from `ui_settings` by the root layout before the app tree mounts.
export const dockSlotsAtom = atom<string[]>(DEFAULT_DOCK_SLOTS);
