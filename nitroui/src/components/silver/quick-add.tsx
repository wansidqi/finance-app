import { useEffect, useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, View, useSafeAreaInsets } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import type { TransactionType } from "../../interface/transaction";
import { TransactionSheet } from "../transactions/transaction-sheet";
import { AssetSheet } from "../asset/asset-sheet";
import { LiabilitySheet } from "../liability/liability-sheet";
import { GoalSheet } from "../goals/goal-sheet";
import { IconButton } from "./icon-button";
import { AppText } from "./app-text";
import { SheetDragContext } from "./sheet";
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
 * - Only TransactionSheet accepts `embedded` + `switcher` props in NitroUI,
 *   so the switcher strip (mobile geometry verbatim: ground track, hairline
 *   border, verdigrisDeep pill, 40px segments) is rendered inside its sheet
 *   header. The asset / commitment / goal sheets are standalone SheetHost
 *   sheets without a header slot, so switching to one of those modes opens
 *   that sheet on its own (its own scrim, no switcher inside it): switch
 *   back by closing and reopening the "+". Mobile keeps all four forms
 *   mounted in one Modal; here switching unmounts the transaction form
 *   (its in-progress state is lost), as in the previous NitroUI cut.
 * - The pill is each segment's own selected background instead of mobile's
 *   animated absolute pill (no Reanimated; resting geometry identical).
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
      layout={{ flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center" }}
      style={{ background: selected ? palette.verdigrisDeep : "transparent", cornerRadius: 11 }}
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
 * Host for the quick-add popup: its own scrim + drag context (mobile's
 * Modal) with the transaction sheet embedded inside; the other modes open
 * their standalone sheets (see header). Mount last in a full-screen
 * container so the scrim covers the screen.
 */
export function QuickAddSheet({ visible, onClose, onSaved, initialType, initialAllocationId, initialMode = "transaction", showSwitcher = false }: SheetProps) {
  const insets = useSafeAreaInsets();
  const { gesture, sheetRef } = useSheetDrag(visible, onClose);
  const [mode, setMode] = useState<Mode>(initialMode);

  // Start on the form that matches the page the popup was opened from.
  useEffect(() => {
    if (visible) setMode(initialMode);
  }, [visible, initialMode]);

  if (!visible) return null;

  const switcher = showSwitcher ? (
    <View
      layout={{ flexDirection: "row", padding: 3, borderWidth: 1 }}
      style={{ background: palette.ground, borderColor: palette.hairlineSoft, cornerRadius: 14 }}
    >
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

  return (
    <>
      {mode === "transaction" ? (
        <View
          layout={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            justifyContent: "flex-end",
            paddingTop: insets.top + 24,
          }}
          style={{ background: palette.scrim }}
        >
          <SheetDragContext.Provider value={gesture}>
            <View ref={sheetRef} layout={{ flexShrink: 1, minHeight: 0 }}>
              <TransactionSheet
                embedded
                visible={visible}
                onClose={onClose}
                onSaved={onSaved}
                initialType={initialType}
                initialAllocationId={initialAllocationId}
                switcher={switcher}
              />
            </View>
          </SheetDragContext.Provider>
        </View>
      ) : null}
      {mode === "asset" ? <AssetSheet visible={visible} onClose={onClose} onSaved={onSaved} /> : null}
      {mode === "commitment" ? <LiabilitySheet visible={visible} onClose={onClose} onSaved={onSaved} /> : null}
      {mode === "goal" ? <GoalSheet visible={visible} onClose={onClose} onSaved={onSaved} /> : null}
    </>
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
