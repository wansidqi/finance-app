import { useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  AnimationCurve,
  GestureRecognizerState,
  PanGestureRecognizer,
  View,
  useKeyboardInset,
  type StyleProps,
  type ViewRef,
} from "nitro-ui-renderer";
import { duration } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { SheetDragContext, useWindowHeight } from "./sheet";

/**
 * Drag-down-to-dismiss for a bottom sheet: the gesture follows the finger, then
 * either flies off (far or fast enough, calling `onClose`) or settles back.
 * Attach `gesture` via `SheetDragContext` and `sheetRef` to the sheet wrapper.
 *
 * Port note: Reanimated's shared value / animated style have no equivalent in
 * nitro-ui-renderer, so the recognizer drives the wrapper imperatively
 * (setTranslation + view.animate) through `sheetRef`. The renderer Animator
 * has no completion callback, so dismissal fires `onClose` on a timer matching
 * the exit animation length (`duration.base`). There is no
 * activeOffsetY/failOffsetX either: `gestureRecognizerShouldBegin` accepts the
 * drag once it is downward-dominant, which approximates mobile's
 * activeOffsetY(8) / failOffsetX(±24).
 */
export function useSheetDrag(visible: boolean, onClose: () => void) {
  const sheetRef = useRef<ViewRef>(null);
  const screenHeight = useWindowHeight();
  const latest = useRef({ onClose, screenHeight });
  latest.current = { onClose, screenHeight };
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const gesture = useMemo(() => {
    const recognizer = new PanGestureRecognizer();
    recognizer.gestureRecognizerShouldBegin = (r, view) => {
      const { x, y } = r.translation(view);
      return y > 0 && Math.abs(y) >= Math.abs(x);
    };
    recognizer.onPan = (r, view) => {
      const sheet = sheetRef.current;
      if (!sheet) return;
      if (dismissTimer.current) {
        clearTimeout(dismissTimer.current);
        dismissTimer.current = null;
      }
      if (r.state === GestureRecognizerState.Began || r.state === GestureRecognizerState.Changed) {
        const { y } = r.translation(view);
        sheet.setTranslation(0, Math.max(0, y), 0);
        return;
      }
      if (r.state === GestureRecognizerState.Ended) {
        const { y } = r.translation(view);
        const { y: velocityY } = r.velocity(view);
        if (y > 110 || velocityY > 900) {
          const exitY = latest.current.screenHeight > 0 ? latest.current.screenHeight : sheet.getFrameInWindow().height;
          sheet
            .animate(duration.base / 1000, AnimationCurve.EaseOut, () => {
              sheet.setTranslation(0, exitY, 0);
            })
            .startAnimation();
          dismissTimer.current = setTimeout(() => latest.current.onClose(), duration.base);
        } else {
          sheet
            .animate(duration.base / 1000, AnimationCurve.EaseOut, () => {
              sheet.setTranslation(0, 0, 0);
            })
            .startAnimation();
        }
        return;
      }
      if (r.state === GestureRecognizerState.Cancelled || r.state === GestureRecognizerState.Failed) {
        sheet
          .animate(duration.base / 1000, AnimationCurve.EaseOut, () => {
            sheet.setTranslation(0, 0, 0);
          })
          .startAnimation();
      }
    };
    return recognizer;
  }, []);

  // Fresh position every time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    if (dismissTimer.current) {
      clearTimeout(dismissTimer.current);
      dismissTimer.current = null;
    }
    sheetRef.current?.setTranslation(0, 0, 0);
  }, [visible]);

  useEffect(() => {
    return () => {
      if (dismissTimer.current) clearTimeout(dismissTimer.current);
    };
  }, []);

  return { gesture, sheetRef };
}

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Extra scrim styling (e.g. top padding to keep a tall sheet below the status bar). */
  scrimStyle?: StyleProps;
  /**
   * Quick-add mode: the parent already provides the scrim and keyboard
   * avoidance, so this renders only its children (when visible).
   */
  embedded?: boolean;
  children: ReactNode;
};

/**
 * In-screen scrim + keyboard avoidance around a bottom Sheet; drag the sheet
 * header down to close.
 *
 * Port notes / trade-offs:
 * - Deliberately NOT a native modal route: nitro-ui-navigation does support
 *   `presentation: "modal"` with sheet detents/grabber/corner radius in its
 *   option types (undocumented in docs/navigation/components/stack-screen.md),
 *   but routing every form would break the SheetHost/embedded call sites and
 *   the quick-add form swapping. This overlay keeps the mobile API 1:1.
 * - No RN `Modal`: this renders an absolute-fill overlay of its nearest
 *   parent, so it must be mounted in a full-screen container to cover the
 *   whole screen (and above siblings rendered after it). Android system Back
 *   is not intercepted (the native modal presentation would handle it).
 * - Keyboard avoidance is `paddingBottom: useKeyboardInset()` on the scrim,
 *   per docs/keyboard/use-keyboard-inset.md, replacing KeyboardAvoidingView.
 */
export function SheetHost({ visible, onClose, scrimStyle, embedded, children }: Props) {
  const drag = useSheetDrag(visible, onClose);
  const keyboardInset = useKeyboardInset();
  const embeddedRef = useRef<ViewRef>(null);

  // Swapping forms inside the quick-add popup: the incoming sheet eases up and in.
  useEffect(() => {
    if (!visible || !embedded) return;
    const view = embeddedRef.current;
    if (!view) return;
    view.setTranslation(0, 14, 0);
    view.opacity = 0;
    view
      .animate(duration.base / 1000, AnimationCurve.EaseOut, () => {
        view.setTranslation(0, 0, 0);
        view.opacity = 1;
      })
      .startAnimation();
  }, [visible, embedded]);

  if (!visible) return null;
  if (embedded) {
    return (
      <View ref={embeddedRef} layout={{ flexShrink: 1, minHeight: 0 }}>
        {children}
      </View>
    );
  }
  return (
    <View
      layout={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        justifyContent: "flex-end",
        paddingBottom: keyboardInset,
      }}
      style={{ background: palette.scrim, ...scrimStyle }}
    >
      <SheetDragContext.Provider value={drag.gesture}>
        <View ref={drag.sheetRef} layout={{ flexShrink: 1, minHeight: 0 }}>
          {children}
        </View>
      </SheetDragContext.Provider>
    </View>
  );
}
