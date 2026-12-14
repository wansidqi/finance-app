import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { atom, useSetAtom } from "jotai";
import {
  AnimationCurve,
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  View,
  useKeyboardInset,
  useSafeAreaInsets,
  type StyleProps,
  type ViewRef,
} from "nitro-ui-renderer";
import { duration } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { SheetDragContext, useWindowHeight } from "./sheet";

/**
 * Android hardware-Back interceptors for in-screen overlays (sheets, modals).
 *
 * Why a registry: neither nitro-ui-renderer nor nitro-ui-core exposes a
 * global hardware-Back listener (no BackHandler/addEventListener equivalent
 * in their `src/`), and the only Back hook shipping today is the navigation
 * screen option `onAndroidBackPress` (`StackNavigationOptions`, wired in
 * `StackScreen` from `Stack.Screen` options / `screenOptions`). Sheets and
 * modals here are in-screen overlays, not routes, so a screen-level handler
 * cannot see their state: they register themselves here while visible
 * (mobile parity: RN `Modal onRequestClose` on SheetHost/ConfirmDeleteModal),
 * and the mounted screen forwards its Back press to the registry.
 *
 * Semantics: handlers form a stack; `consumeBackInterceptor` invokes only
 * the most recently registered one (the overlay painted on top) and returns
 * `true`. It does not unregister it — the owner unregisters by hiding or
 * unmounting (see `useBackInterceptor`), so a handler that declines to close
 * keeps receiving Back presses instead of silently dropping to the screen
 * below.
 *
 * Parent wiring needed (in the navigator/screens — NOT done here): every
 * stack screen that can host an overlay must install `onAndroidBackPress`
 * and fall through to the default pop when nothing is registered, because
 * a screen with a handler skips the native stack pop/preview:
 *
 * ```tsx
 * import { consumeBackInterceptor } from "../components/silver/sheet-host";
 *
 * <Stack.Screen
 *   name="…"
 *   component={…}
 *   options={({ navigation }) => ({
 *     onAndroidBackPress: () => {
 *       if (!consumeBackInterceptor()) navigation.goBack();
 *     },
 *   })}
 * />
 * ```
 *
 * Caveat: at a stack root `navigation.goBack()` is a no-op, so with the
 * handler always installed root Back is swallowed when no overlay is open
 * instead of passing to Android (exiting the app) as it would with no
 * handler. Root screens hosting sheets either accept that or install the
 * handler conditionally from their own visible-overlay state.
 */
/**
 * Number of SheetHosts currently visible. The App shell hides the Dock
 * while any sheet is open: sheets are in-screen overlays (absolute-fill of
 * their screen), so without this the Dock — rendered at the app root above
 * the navigator — paints over the sheet's footer. Mobile sheets are native
 * modals above the tab bar; hiding the dock matches that layering.
 */
export const sheetOpenCountAtom = atom(0);

export type BackInterceptor = () => void;

const backInterceptors: BackInterceptor[] = [];

/** Register `handler` as a Back interceptor; returns its unregister fn. */
export function registerBackInterceptor(handler: BackInterceptor): () => void {
  if (!backInterceptors.includes(handler)) backInterceptors.push(handler);
  return () => unregisterBackInterceptor(handler);
}

/** Remove every registration of `handler` (no-op if not registered). */
export function unregisterBackInterceptor(handler: BackInterceptor): void {
  for (let i = backInterceptors.length - 1; i >= 0; i--) {
    if (backInterceptors[i] === handler) backInterceptors.splice(i, 1);
  }
}

/** Whether any overlay currently intercepts Back. */
export function hasBackInterceptor(): boolean {
  return backInterceptors.length > 0;
}

/**
 * Dispatch a hardware-Back press to the topmost interceptor, if any.
 * Returns `true` when one consumed it (the screen must NOT also pop);
 * `false` means the caller should fall through to its default pop/exit.
 */
export function consumeBackInterceptor(): boolean {
  const top = backInterceptors[backInterceptors.length - 1];
  if (!top) return false;
  top();
  return true;
}

/**
 * Register `handler` while `active`, unregistering on hide/unmount. The
 * latest handler is kept in a ref so a fresh `onClose`/`onCancel` identity
 * does not churn the registration.
 */
export function useBackInterceptor(active: boolean, handler: BackInterceptor): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    return registerBackInterceptor(() => handlerRef.current());
  }, [active]);
}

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
 *   closes it via the back-interceptor registry above (mobile's
 *   `onRequestClose`), but only once the hosting screen wires
 *   `onAndroidBackPress` to `consumeBackInterceptor` — see there.
 * - Keyboard avoidance is `paddingBottom: useKeyboardInset()` on the scrim,
 *   per docs/keyboard/use-keyboard-inset.md, replacing KeyboardAvoidingView.
 * - The scrim background extends to the window top (its own layer with
 *   explicit full-window height and a negative `top`, seeded from the
 *   ScreenFrame header geometry and corrected by measurement), so the
 *   screen header dims behind the sheet exactly as under mobile's Modal —
 *   absolute-fill of the screen's content area alone would leave it bright.
 */
export function SheetHost({ visible, onClose, scrimStyle, embedded, children }: Props) {
  // Hardware Back closes the sheet (mobile Modal onRequestClose) when the
  // hosting screen forwards its onAndroidBackPress to the registry.
  useBackInterceptor(visible, onClose);
  // The scrim must cover the whole screen like mobile's native Modal, but
  // it is absolute-fill of its parent — inside ScreenFrame that is the
  // content area below the header, leaving the title bar undimmed. Extend
  // the top edge up to the window top instead: seeded from the ScreenFrame
  // header geometry (safe-area top + 4pt padding + 48pt row), then corrected
  // by measuring the scrim's actual window-top offset once visible.
  const insets = useSafeAreaInsets();
  const windowHeight = useWindowHeight();
  const [topExtend, setTopExtend] = useState(insets.top + 52);
  const scrimRef = useRef<ViewRef>(null);
  useEffect(() => {
    if (!visible || embedded) return;
    // The container itself always spans its parent (below the header), so
    // its window-top offset is exactly the extension the background needs.
    const frame = scrimRef.current?.getFrameInWindow();
    if (frame && frame.y > 0) setTopExtend(frame.y);
  }, [visible, embedded]);
  const setSheetOpenCount = useSetAtom(sheetOpenCountAtom);
  useEffect(() => {
    if (!visible) return undefined;
    setSheetOpenCount((c) => c + 1);
    return () => setSheetOpenCount((c) => Math.max(0, c - 1));
  }, [visible, setSheetOpenCount]);
  const drag = useSheetDrag(visible, onClose);
  const keyboardInset = useKeyboardInset();
  const embeddedRef = useRef<ViewRef>(null);
  // A plain scrim view consumes no touches in this renderer (only views with
  // recognizers are hit), so taps would fall through to the screen behind —
  // the swallow tap makes the scrim block like mobile's Modal does. It does
  // not dismiss (mobile's scrim has no tap action either).
  const swallowTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {};
    return recognizer;
  }, []);

  // Swapping forms inside the quick-add popup: the incoming sheet fades in
  // place. (Mobile slides up 14pt here too, but on device that read as
  // close-then-reopen on every tab switch; fade-only keeps the popup feeling
  // continuously open. The initial popup open still arrives via the sheet.)
  useEffect(() => {
    if (!visible || !embedded) return;
    const view = embeddedRef.current;
    if (!view) return;
    view.opacity = 0;
    view
      .animate(duration.base / 1000, AnimationCurve.EaseOut, () => {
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
      ref={scrimRef}
      layout={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        justifyContent: "flex-end",
        paddingBottom: keyboardInset,
      }}
    >
      {/* Background layer extended to the window top: explicit full-window
          height with a negative `top` (and no `bottom`, the combination that
          renders on device — negative top/margin with bottom set did not),
          so the screen header dims behind the sheet like mobile's Modal. It
          overflows below the screen harmlessly (clipped by the window). */}
      <View
        layout={{ position: "absolute", top: -topExtend, left: 0, right: 0, height: windowHeight }}
        style={{ background: palette.scrim, ...scrimStyle }}
        gestureRecognizers={[swallowTap]}
      />
      <SheetDragContext.Provider value={drag.gesture}>
        <View ref={drag.sheetRef} layout={{ flexShrink: 1, minHeight: 0 }}>
          {children}
        </View>
      </SheetDragContext.Provider>
    </View>
  );
}
