import { createContext, useContext, type ReactNode } from "react";

/**
 * How a destination screen is being shown. The same screen component can be a
 * tab (pinned to the tab bar: no back button, room for the bar) or a pushed
 * screen (opened from More: back button, no bar). `null` means the screen is
 * not a configurable destination and keeps its own props.
 *
 * Ported verbatim from mobile (pure React context, renderer-agnostic).
 */
export type ScreenMode = "tab" | "pushed" | null;

const ScreenModeContext = createContext<ScreenMode>(null);

export function useScreenMode(): ScreenMode {
  return useContext(ScreenModeContext);
}

export function TabScreen({ children }: { children: ReactNode }) {
  return <ScreenModeContext.Provider value="tab">{children}</ScreenModeContext.Provider>;
}

export function PushedScreen({ children }: { children: ReactNode }) {
  return <ScreenModeContext.Provider value="pushed">{children}</ScreenModeContext.Provider>;
}
