import { useMemo, useRef, type ReactNode } from "react";
import { TapGestureRecognizer, Text, View, useSafeAreaInsets } from "nitro-ui-renderer";
import { palette, CONTENT_INSET } from "../../constants/palette";
import { fontDisplay } from "../../theme/fonts";
import { useScreenMode } from "./screen-mode";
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
  /** Explicit bottom padding for the content area; overrides `dock` when set. */
  bottomPadding?: number;
  children: ReactNode;
};

/**
 * Screen frame for Oxidised Silver Filigree: a blackened ground with a soft
 * lift at the top, a wordmark row, an optional verdict, and the engraved spine.
 * Children are laid out at CONTENT_INSET from the left, clear of the spine.
 *
 * Port adaptations (API unchanged):
 * - Safe-area insets come from nitro-ui-renderer's useSafeAreaInsets.
 * - No useDestinationNav fallback: the back control only appears when the
 *   caller passes `onBack` (tab mode still suppresses it, as in mobile).
 *   Navigation wiring belongs to the screen/nav port.
 * - Dock clearance is simplified to a single bottom padding on the content
 *   area (`bottomPadding` if given, else DOCK_CLEARANCE when docked); the
 *   mobile tab/pushed barReserve interplay is dropped.
 */
export function ScreenFrame({ title, onBack: onBackProp, right, hero, spine = false, dock: dockProp = true, bottomPadding, children }: Props) {
  const insets = useSafeAreaInsets();
  const headerTop = insets.top + 4;
  const mode = useScreenMode();
  const onBack = mode === "tab" ? undefined : onBackProp;
  const dock = mode === "tab" ? true : mode === "pushed" ? false : dockProp;
  const contentBottomPadding = bottomPadding ?? (dock ? DOCK_CLEARANCE : 0);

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
              font={fontDisplay}
              fontSize={22}
              lineHeight={28}
              color={palette.inkBright}
              layout={{ flex: 1 }}
            >
              {title}
            </Text>
          </View>
          {right ? (
            <View layout={{ flexDirection: "row", alignItems: "center", gap: 10 }}>{right}</View>
          ) : null}
        </View>
        {hero ? (
          <View layout={{ paddingBottom: 8, paddingRight: 20, paddingTop: 12, paddingLeft: CONTENT_INSET }}>{hero}</View>
        ) : null}
      </View>
      {spine && <Spine top={headerTop + 52} bottom={dock ? 104 + insets.bottom : 24} />}
      <View layout={{ flex: 1, paddingBottom: contentBottomPadding }}>{children}</View>
    </View>
  );
}
