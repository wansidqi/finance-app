import { useMemo, useRef, useState, type ReactNode } from "react";
import { TapGestureRecognizer, Text, View, useSafeAreaInsets } from "nitro-ui-renderer";
import { palette, CONTENT_INSET } from "../../constants/palette";
import { fontSansSemiBold } from "../../theme/fonts";
import { useScreenMode } from "./screen-mode";
import { goBack } from "../../hooks/use-destination-nav";
import { AllDevTools } from "../dev/all-dev-tools";
import { DevToolsButton, DevToolsSheet } from "../dev/dev-tools";
import { SilverIcon } from "./silver-icon";
import { Spine } from "./spine";
import { Veins } from "./veins";

/** Bottom padding a scrolling list needs to clear the floating dock. */
export const DOCK_CLEARANCE = 112;

/** Height of the dock's row of tabs, above the bottom safe-area inset. */
export const DOCK_BAR_HEIGHT = 64;

type Props = {
  title: string;
  /** Pushed screens: shows a back control left of the title. */
  onBack?: () => void;
  /** Header controls (IconButton), right of the title. */
  right?: ReactNode;
  /** The verdict or total at the top, at the spine's content offset. */
  hero?: ReactNode;
  /** Draw the engraved ruler down the left edge (default false). */
  spine?: boolean;
  /** Tab screens leave room for the floating dock; pushed screens do not. */
  dock?: boolean;
  /**
   * Nitro-only additive override (no mobile equivalent): explicit bottom
   * padding for the content area, replacing the mobile barReserve below.
   * Mobile-parity callers leave it unset; nitro tab screens whose scroll
   * content carries no list-level clearance pass DOCK_CLEARANCE here.
   */
  bottomPadding?: number;
  /**
   * Dev-only skeleton preview for the header DevTools sheet (mobile parity):
   * pass the host screen's preview state; the sheet's toggle drives it.
   * The wrench button and sheet render nothing in release builds.
   */
  devSkeleton?: { active: boolean; onToggle: () => void };
  children: ReactNode;
};

/**
 * Screen frame for Oxidised Silver Filigree: a blackened ground with a soft
 * lift at the top, a wordmark row, an optional verdict, and the engraved spine.
 * Children are laid out at CONTENT_INSET from the left, clear of the spine.
 *
 * Port adaptations (API unchanged from mobile):
 * - Safe-area insets come from nitro-ui-renderer's useSafeAreaInsets.
 * - Pushed-mode back fallback restored to mobile parity (an earlier port
 *   dropped it, which silently removed the back control from every screen
 *   relying on it — Home, Transactions, Reports): in pushed mode the back
 *   control defaults to goBack (mobile: nav.back) unless the caller passes
 *   onBack; tab mode still suppresses it, null mode keeps only explicit.
 * - Otherwise verbatim from mobile, including the tab-mode barReserve:
 *   screens built as pushed pages pad their lists for no bar, so in tab mode
 *   with dock={false} the content area reserves DOCK_BAR_HEIGHT + bottom
 *   inset; in every other mode the wrapper has no bottom padding and tab
 *   screens pad their own lists with DOCK_CLEARANCE (as mobile screens do).
 *   `bottomPadding`, when passed, replaces that reserve (see Props).
 *   No mobile caller passes `spine` or `hero`; both props are kept for parity.
 */
export function ScreenFrame({ title, onBack: onBackProp, right, hero, spine = false, dock: dockProp = true, bottomPadding, devSkeleton, children }: Props) {
  const insets = useSafeAreaInsets();
  const headerTop = insets.top + 4;
  const mode = useScreenMode();
  // A configurable destination follows how it is shown, not how it was written:
  // as a tab it has no back control and sits above the bar; pushed, it gets a back control.
  const onBack = mode === "tab" ? undefined : (onBackProp ?? (mode === "pushed" ? goBack : undefined));
  const dock = mode === "tab" ? true : mode === "pushed" ? false : dockProp;
  // Screens built as pushed pages pad their lists for no bar; keep their ends clear of it.
  const barReserve = bottomPadding ?? (mode === "tab" && !dockProp ? DOCK_BAR_HEIGHT + insets.bottom : 0);

  const [devToolsOpen, setDevToolsOpen] = useState(false);

  // Latest-callback ref so the memoized recognizer never goes stale.
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const backTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => onBackRef.current?.();
    return recognizer;
  }, []);

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View
        isUserInteractionEnabled={false}
        layout={{ position: "absolute", top: 0, left: 0, right: 0, height: 440 }}
        style={{
          background: {
            type: "linear-gradient",
            colors: [palette.groundHi, palette.ground],
            start: { x: 0, y: 0 },
            end: { x: 0, y: 1 },
          },
        }}
      />
      <Veins strength={hero ? 1 : 0.7} />
      <View layout={{ paddingTop: headerTop }}>
        <View
          layout={{
            minHeight: 48,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingRight: 20,
            paddingLeft: onBack ? 12 : CONTENT_INSET,
          }}
        >
          <View layout={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 4 }}>
            {onBack ? (
              <View
                layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
                gestureRecognizers={[backTap]}
              >
                <SilverIcon name="chevron-back" size={22} color={palette.ink} />
              </View>
            ) : null}
            <Text
              numberOfLines={1}
              font={fontSansSemiBold}
              fontSize={22}
              lineHeight={28}
              color={palette.inkBright}
              layout={{ flex: 1 }}
            >
              {title}
            </Text>
          </View>
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <DevToolsButton onPress={() => setDevToolsOpen(true)} />
            {right}
          </View>
        </View>
        {hero ? (
          <View layout={{ paddingBottom: 8, paddingRight: 20, paddingTop: 12, paddingLeft: CONTENT_INSET }}>{hero}</View>
        ) : null}
      </View>
      {spine && <Spine top={headerTop + 52} bottom={dock ? 104 + insets.bottom : 24} />}
      <View layout={barReserve ? { flex: 1, paddingBottom: barReserve } : { flex: 1 }}>{children}</View>
      <DevToolsSheet visible={devToolsOpen} onClose={() => setDevToolsOpen(false)}>
        <AllDevTools skeleton={devSkeleton} />
      </DevToolsSheet>
    </View>
  );
}
