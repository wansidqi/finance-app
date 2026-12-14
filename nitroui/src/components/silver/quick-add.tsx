import { useEffect, useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, View, useKeyboardInset, useSafeAreaInsets } from "nitro-ui-renderer";
import { MotionView, useMotionValue, useTransform } from "nitro-motion/react";
import { duration, easeOut, haptic } from "../../constants/motion";
import { useWindowWidth } from "../../hooks/use-window-width";
import { palette } from "../../constants/palette";
import type { TransactionType } from "../../interface/transaction";
import { TransactionSheet } from "../transactions/transaction-sheet";
import { AssetSheet } from "../asset/asset-sheet";
import { LiabilitySheet } from "../liability/liability-sheet";
import { GoalSheet } from "../goals/goal-sheet";
import { IconButton } from "./icon-button";
import { AppText } from "./app-text";
import { SheetDragContext, useWindowHeight } from "./sheet";
import { useSheetDrag } from "./sheet-host";
import { SilverIcon } from "./silver-icon";

/**
 * Quick-add, ported from mobile components/silver/quick-add.tsx: the centre
 * "+" popup opens on the form for the current page (Home -> asset, Activity
 * -> transaction, Commitments -> commitment, Goals -> goal; see App.tsx's
 * ADD_MODE) and the strip under the title switches between the transaction,
 * asset, commitment and goal forms. Each form is the app's existing add
 * sheet.
 *
 * Renderer/component adaptations vs mobile:
 * - One popup hosts all four forms embedded (mobile's single Modal): the
 *   scrim, drag gesture and keyboard padding live here; each sheet renders
 *   its Sheet without its own SheetHost scrim, switching only swaps which
 *   sheet is visible inside the same popup. Form state lives above each
 *   sheet's SheetHost, so switching modes keeps in-progress input (the
 *   sheets' seed-on-visible effects behave as mobile's do).
 * - The switcher pill animates via a MotionValue (mobile's Reanimated
 *   withTiming): segment width derives from the window width (sheet
 *   content minus track padding/border) since the renderer has no
 *   onLayout measuring.
 * - `showSwitcher` defaults off so existing standalone callers (the
 *   Activity header "+") keep mobile's plain add-transaction sheet; the
 *   dock's centre "+" (App.tsx) passes it on.
 */

export type QuickAddMode = "transaction" | "asset" | "commitment" | "goal";
type Mode = QuickAddMode;

const MODES: { value: Mode; label: string }[] = [
  { value: "transaction", label: "Transaction" },
  { value: "asset", label: "Asset" },
  { value: "commitment", label: "Commitment" },
  { value: "goal", label: "Goal" },
];

function ModeSegment({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current();
    return recognizer;
  }, []);
  return (
    <View
      layout={{ flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", overflow: "hidden" }}
      style={{ cornerRadius: 11 }}
      gestureRecognizers={[tap]}
    >
      <AppText
        fontWeight={selected ? "semibold" : "regular"}
        fontSize={13}
        color={selected ? palette.inkBright : palette.inkSoft}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </View>
  );
}

type ButtonProps = {
  label?: string;
  onPress: () => void;
  /** Header icon button (default) or a floating action button pinned bottom-right. */
  floating?: boolean;
  alert?: boolean;
};

/** The "+" affordance: header IconButton by default, a floating gold circle when `floating`. */
export function QuickAddButton({ label = "Add transaction", onPress, floating, alert }: ButtonProps) {
  const insets = useSafeAreaInsets();
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      haptic.select();
      latest.current();
    };
    return recognizer;
  }, []);

  if (!floating) {
    return <IconButton icon="add" label={label} onPress={onPress} alert={alert} />;
  }
  return (
    <View
      layout={{
        position: "absolute",
        right: 20,
        bottom: insets.bottom + 24,
        width: 56,
        height: 56,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
      }}
      style={{ background: palette.gold, borderColor: palette.gold, cornerRadius: 28 }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name="add" size={26} color={palette.ground} />
      {alert ? (
        <View
          layout={{ position: "absolute", top: -1, right: -1, width: 12, height: 12, borderWidth: 2 }}
          style={{ background: palette.ember, borderColor: palette.ground, cornerRadius: 6 }}
        />
      ) : null}
    </View>
  );
}

type SheetProps = {
  visible: boolean;
  onClose: () => void;
  onSaved?: () => void;
  initialType?: TransactionType;
  initialAllocationId?: number | null;
  /** Form the popup opens on (mobile: the current page's form). Default transaction. */
  initialMode?: Mode;
  /** Show the mode switcher strip (dock centre "+"); standalone callers leave it off. */
  showSwitcher?: boolean;
};

/**
 * Host for the quick-add popup (mobile's single Modal): its own scrim,
 * drag context and keyboard padding, with all four forms embedded inside
 * and only the active mode's sheet visible. Mount last in a full-screen
 * container so the scrim covers the screen.
 */
export function QuickAddSheet({ visible, onClose, onSaved, initialType, initialAllocationId, initialMode = "transaction", showSwitcher = false }: SheetProps) {
  const insets = useSafeAreaInsets();
  const keyboardInset = useKeyboardInset();
  const windowHeight = useWindowHeight();
  // One height for every mode inside the popup (3/4 window, same status-bar
  // cap as the goal sheet's standalone height), so switching tabs never
  // resizes the sheet.
  const popupHeight =
    windowHeight > 0 ? Math.round(Math.min(windowHeight * 0.75, Math.max(0, windowHeight - insets.top - 24))) : undefined;
  const { gesture, sheetRef } = useSheetDrag(visible, onClose);
  const [mode, setMode] = useState<Mode>(initialMode);
  const winW = useWindowWidth();
  // Swallow taps on the scrim so they don't fall through to the screen
  // behind (plain views consume no touches in this renderer).
  const swallowTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {};
    return recognizer;
  }, []);
  // Switcher track width = sheet content width (window − 44 sheet padding);
  // segments share it minus track padding+border (6), derived from the
  // window width since the renderer has no onLayout measuring.
  const segW = winW > 0 ? (winW - 44 - 6) / MODES.length : 0;
  const pillIndex = useMotionValue(0);
  const pillX = useTransform(pillIndex, (v) => v * segW);

  // Start on the form that matches the page the popup was opened from.
  useEffect(() => {
    if (visible) setMode(initialMode);
  }, [visible, initialMode]);

  useEffect(() => {
    const i = MODES.findIndex((m) => m.value === mode);
    pillIndex.animateTo(i, { durationMs: duration.base, easing: easeOut });
  }, [mode, pillIndex]);

  if (!visible) return null;

  const switcher = showSwitcher ? (
    <View
      layout={{ flexDirection: "row", padding: 3, borderWidth: 1, overflow: "hidden" }}
      style={{ background: palette.ground, borderColor: palette.hairlineSoft, cornerRadius: 14 }}
    >
      {segW > 0 ? (
        <MotionView
          isUserInteractionEnabled={false}
          layout={{ position: "absolute", top: 3, left: 3, bottom: 3, width: segW }}
          style={{ background: palette.verdigrisDeep, cornerRadius: 11 }}
          motionStyle={{ x: pillX }}
        />
      ) : null}
      {MODES.map((m) => (
        <ModeSegment
          key={m.value}
          label={m.label}
          selected={mode === m.value}
          onPress={() => {
            if (mode === m.value) return;
            haptic.select();
            setMode(m.value);
          }}
        />
      ))}
    </View>
  ) : undefined;

  // One popup for the whole quick-add (mobile's single Modal): scrim, drag
  // and keyboard avoidance live here; switching modes only swaps which
  // embedded sheet is visible inside it, so nothing closes and reopens.
  return (
    <View
      layout={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        justifyContent: "flex-end",
        paddingTop: insets.top + 24,
        paddingBottom: keyboardInset,
      }}
      style={{ background: palette.scrim }}
      gestureRecognizers={[swallowTap]}
    >
      <SheetDragContext.Provider value={gesture}>
        <View ref={sheetRef} layout={{ flexShrink: 1, minHeight: 0 }}>
          <TransactionSheet
            embedded
            visible={mode === "transaction"}
            onClose={onClose}
            onSaved={onSaved}
            initialType={initialType}
            initialAllocationId={initialAllocationId}
            switcher={switcher}
            heightOverride={popupHeight}
          />
          <AssetSheet embedded visible={mode === "asset"} onClose={onClose} onSaved={onSaved} switcher={switcher} heightOverride={popupHeight} />
          <LiabilitySheet
            embedded
            visible={mode === "commitment"}
            onClose={onClose}
            onSaved={onSaved}
            initialKind="commitment"
            switcher={switcher}
            heightOverride={popupHeight}
          />
          <GoalSheet embedded visible={mode === "goal"} onClose={onClose} onSaved={onSaved} switcher={switcher} heightOverride={popupHeight} />
        </View>
      </SheetDragContext.Provider>
    </View>
  );
}

type QuickAddProps = {
  onSaved?: () => void;
  initialType?: TransactionType;
  initialAllocationId?: number | null;
  /** Render the floating "+" instead of the header icon button. */
  floating?: boolean;
  label?: string;
  initialMode?: Mode;
  showSwitcher?: boolean;
};

/** Self-contained "+" button + quick-add sheet (own open state). */
export function QuickAdd({ onSaved, initialType, initialAllocationId, floating, label, initialMode, showSwitcher }: QuickAddProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <QuickAddButton label={label} floating={floating} onPress={() => setOpen(true)} />
      <QuickAddSheet
        visible={open}
        onClose={() => setOpen(false)}
        onSaved={onSaved}
        initialType={initialType}
        initialAllocationId={initialAllocationId}
        initialMode={initialMode}
        showSwitcher={showSwitcher}
      />
    </>
  );
}
