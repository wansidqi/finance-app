import { useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, View, useSafeAreaInsets } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import type { TransactionType } from "../../interface/transaction";
import { TransactionSheet } from "../transactions/transaction-sheet";
import { IconButton } from "./icon-button";
import { SheetDragContext } from "./sheet";
import { useSheetDrag } from "./sheet-host";
import { SilverIcon } from "./silver-icon";

/**
 * Quick-add for transactions, ported (simplified) from mobile
 * components/silver/quick-add.tsx.
 *
 * Simplifications vs mobile:
 * - Transaction only: mobile's popup switches between transaction / asset /
 *   commitment / goal forms under the title. Those other sheets are not
 *   ported yet, so there is no switcher strip here.
 * - Immediate open on tap (mobile's dock defers opening until the press
 *   interaction settles; nitro has no equivalent press sequence to wait out).
 * - No RN Modal / Reanimated pill animation: the sheet-host's embedded mode
 *   plus useSheetDrag provide the scrim + drag-to-dismiss, as the ported
 *   SheetHost documents.
 */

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
};

/**
 * Host for the quick-add transaction sheet: its own scrim + drag context
 * (mobile's Modal), with TransactionSheet embedded inside so switching forms
 * later needs no remount. Mount last in a full-screen container so the
 * scrim covers the screen.
 */
export function QuickAddSheet({ visible, onClose, onSaved, initialType, initialAllocationId }: SheetProps) {
  const insets = useSafeAreaInsets();
  const { gesture, sheetRef } = useSheetDrag(visible, onClose);
  if (!visible) return null;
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
          />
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
};

/** Self-contained "+" button + transaction sheet (own open state). */
export function QuickAdd({ onSaved, initialType, initialAllocationId, floating, label }: QuickAddProps) {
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
      />
    </>
  );
}
