import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSetAtom } from "jotai";
import {
  PanGestureRecognizer,
  TapGestureRecognizer,
  Text,
  View,
  useKeyboardInset,
  useRootContext,
  useSafeAreaInsets,
} from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { calculatorOpenAtom } from "../../state/calculator.state";
import { fontSansRegular, fontSansSemiBold } from "../../theme/fonts";
import { DismissKeyboard } from "./dismiss-keyboard";
import { SilverIcon } from "./silver-icon";

/** When provided (by SheetHost / the quick-add popup), dragging the sheet header moves the sheet and can dismiss it. */
export const SheetDragContext = createContext<PanGestureRecognizer | null>(null);

/**
 * Root-view height in points. nitro-ui-renderer has no useWindowDimensions, so
 * this reads the hosting view controller's root view frame and subscribes to
 * its size changes (ViewController.addOnSizeChangedListener).
 *
 * The returned height is keyboard-independent, like RN's window dimensions:
 * Android's adjustResize shrinks the root frame by the keyboard height, which
 * would double-shrink form sheets (their height is derived from this value,
 * and the sheet container already shrinks via flexShrink + keyboard padding,
 * as mobile's does). The last height seen with the keyboard hidden is
 * remembered and returned while it is up; it refreshes whenever the keyboard
 * closes (a rotation with the keyboard open corrects itself then too).
 */
export function useWindowHeight(): number {
  const controller = useRootContext();
  const keyboardInset = useKeyboardInset();
  const [height, setHeight] = useState(() => {
    try {
      return controller.view.getFrame().height;
    } catch {
      return 0;
    }
  });
  const fullHeightRef = useRef(0);
  useEffect(() => {
    const initial = controller.view.getFrame().height;
    if (initial > 0) setHeight(initial);
    const subscription = controller.addOnSizeChangedListener((size) => setHeight(size.height));
    return () => subscription.remove();
  }, [controller]);
  useEffect(() => {
    if (keyboardInset === 0 && height > 0) fullHeightRef.current = height;
  }, [height, keyboardInset]);
  return keyboardInset > 0 && fullHeightRef.current > 0 ? fullHeightRef.current : height;
}

type Props = {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  /** Optional strip between the title row and the content (e.g. a mode switcher). */
  header?: ReactNode;
  /** Pinned under the content (primary action), so it never scrolls away. */
  footer?: ReactNode;
  /**
   * Form mode: the sheet takes the one shared form height (`useFormSheetHeight`)
   * whatever its content, so switching between forms never makes it jump. Give
   * the body ScrollView `flex: 1` so it fills the space between header and footer.
   */
  fill?: boolean;
  /** Fill mode only: replaces the shared form height for this sheet (e.g. the goal sheet runs a bit taller). */
  heightOverride?: number;
};

/**
 * The one height every add/edit form sheet uses: two thirds of the window, never
 * closer than 24pt to the status bar. It shrinks (flexShrink) when the
 * keyboard takes the room.
 */
export function useFormSheetHeight() {
  const height = useWindowHeight();
  const insets = useSafeAreaInsets();
  return Math.round(Math.max(0, Math.min((height * 2) / 3, height - insets.top - 24)));
}

/**
 * The bottom sheet frame for every form and picker: rounded top, a teal
 * gradient, a fine gold top edge, a grab handle and a title row with a close
 * control. Render it inside SheetHost's scrim; it supplies its own horizontal
 * padding and the bottom safe-area inset.
 *
 * Port note: Expo LinearGradient becomes the renderer's gradient `background`
 * and the top corners are masked via `maskedCorners` (the bottom corners stay
 * square against the screen edge, as in mobile). a11y props have no renderer
 * equivalents and are dropped; the close control is a TapGestureRecognizer,
 * matching the other silver primitives.
 */
export function Sheet({ title, subtitle, onClose, children, header, footer, fill, heightOverride }: Props) {
  const insets = useSafeAreaInsets();
  const drag = useContext(SheetDragContext);
  const formHeight = useFormSheetHeight();

  const setCalculatorOpen = useSetAtom(calculatorOpenAtom);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => onCloseRef.current();
    return recognizer;
  }, []);
  const calcTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => setCalculatorOpen(true);
    return recognizer;
  }, [setCalculatorOpen]);

  return (
    <View
      layout={{
        borderWidth: 1,
        overflow: "hidden",
        ...(fill ? { height: heightOverride ?? formHeight, flexShrink: 1, minHeight: 0 } : {}),
      }}
      style={{
        background: {
          type: "linear-gradient",
          colors: [palette.plateHi, palette.ground],
          start: { x: 0, y: 0 },
          end: { x: 0, y: 1 },
        },
        borderColor: palette.hairline,
        cornerRadius: 28,
        maskedCorners: ["topLeft", "topRight"],
      }}
    >
      <DismissKeyboard
        layout={{
          paddingHorizontal: 22,
          paddingTop: fill ? 8 : 10,
          paddingBottom: insets.bottom + (fill ? 12 : 16),
          ...(fill ? { flex: 1 } : {}),
        }}
      >
        <GrabArea drag={drag}>
          <View
            layout={{
              alignSelf: "center",
              width: 40,
              height: 4,
              marginBottom: fill ? 10 : 14,
            }}
            style={{ background: palette.hairline, cornerRadius: 2 }}
          />
          <View
            layout={{
              flexDirection: "row",
              alignItems: "flex-start",
              justifyContent: "space-between",
              marginBottom: fill ? 12 : 16,
            }}
          >
            <View layout={{ flex: 1, paddingRight: 12 }}>
              <Text font={fontSansSemiBold} fontSize={20} lineHeight={28} color={palette.inkBright}>
                {title}
              </Text>
              {subtitle ? (
                <Text font={fontSansRegular} fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 2 }}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <View layout={{ flexDirection: "row", alignItems: "center" }}>
              <View
                layout={{ width: 40, height: 44, alignItems: "center", justifyContent: "center" }}
                gestureRecognizers={[calcTap]}
              >
                <SilverIcon name="calculator-outline" size={20} color={palette.gold} />
              </View>
              <View
                layout={{ width: 40, height: 44, alignItems: "center", justifyContent: "center" }}
                gestureRecognizers={[closeTap]}
              >
                <SilverIcon name="close" size={22} color={palette.ink} />
              </View>
            </View>
          </View>
        </GrabArea>
        {header ? <View layout={{ marginBottom: fill ? 12 : 16 }}>{header}</View> : null}
        {fill ? <View layout={{ flex: 1, minHeight: 0 }}>{children}</View> : children}
        {footer ? (
          <View layout={{ paddingTop: 12, marginTop: 8 }}>
            <View
              isUserInteractionEnabled={false}
              layout={{ position: "absolute", top: 0, left: 0, right: 0, height: 1 }}
              style={{ background: palette.hairlineSoft }}
            />
            {footer}
          </View>
        ) : null}
      </DismissKeyboard>
    </View>
  );
}

/** The handle and title row; a drag handle for the quick-add popup when one is provided. */
function GrabArea({ drag, children }: { drag: PanGestureRecognizer | null; children: ReactNode }) {
  if (!drag) return <>{children}</>;
  return <View gestureRecognizers={[drag]}>{children}</View>;
}
