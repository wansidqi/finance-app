import { useEffect, useMemo, useRef } from "react";
import { AnimationCurve, ScrollView, ScrollViewContent, TapGestureRecognizer, View, type ViewRef } from "nitro-ui-renderer";
import { Clipboard } from "nitro-ui-clipboard";
import { duration, haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { AppText } from "../silver/app-text";
import { useBackInterceptor } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";

interface ErrorModalProps {
  visible: boolean;
  error: unknown;
  onClose: () => void;
}

/**
 * Centered error overlay (backdrop + dialog plate), following the in-screen
 * overlay precedent instead of RN Modal: renders nothing when not visible and must be
 * mounted in a full-screen container, after the content it covers.
 * Copy uses nitro-ui-clipboard's synchronous setString. The 10s auto-close
 * and error haptic match mobile. Hardware Back closes it via the
 * back-interceptor registry in `sheet-host` (mobile's Modal had no
 * `onRequestClose`, so this is a small parity-plus); the hosting screen must
 * forward `onAndroidBackPress` to `consumeBackInterceptor` for it to fire.
 *
 * Pixel port of mobile/components/modal/error-modal.tsx: scrim padding 24,
 * plate radius 24 with the plateHi → ground gradient and a 1px hairline
 * border, inner padding 24, header marginBottom 16 (title 20/28 semibold,
 * subtitle marginTop 4 at 14/20 ink-soft), error body capped at 240 high
 * with radius 16, groundHi fill, verdigris-deep border and padding 12
 * (ember 12/16 text), actions marginTop 24 with a 12 gap.
 */
export const ErrorModal = ({ visible, error, onClose }: ErrorModalProps) => {
  const errorString = JSON.stringify(error, null, 2) ?? "";
  const cardRef = useRef<ViewRef>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Swallow taps on the backdrop: plain views consume no touches in this
  // renderer, so without a recognizer they fall through to the screen
  // behind. The tap itself does nothing (mobile's scrim doesn't dismiss).
  const swallowTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {};
    return recognizer;
  }, []);

  useBackInterceptor(visible, onClose);

  useEffect(() => {
    if (!visible) return;
    haptic.error();
    const timer = setTimeout(() => onCloseRef.current(), 10000);
    return () => clearTimeout(timer);
  }, [visible]);

  // Slide-and-fade in, mirroring mobile's FadeInDown entering animation.
  useEffect(() => {
    if (!visible) return;
    const view = cardRef.current;
    if (!view) return;
    view.setTranslation(0, 14, 0);
    view.opacity = 0;
    view
      .animate(duration.base / 1000, AnimationCurve.EaseOut, () => {
        view.setTranslation(0, 0, 0);
        view.opacity = 1;
      })
      .startAnimation();
  }, [visible]);

  const handleCopy = () => {
    try {
      Clipboard.setString(errorString);
    } catch {}
  };

  if (!visible) return null;

  return (
    <View
      layout={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        justifyContent: "center",
        paddingHorizontal: 24,
      }}
      style={{ background: palette.scrim }}
      gestureRecognizers={[swallowTap]}
    >
      <View ref={cardRef} layout={{ width: "100%" }}>
        <View
          layout={{ borderWidth: 1, overflow: "hidden" }}
          style={{
            cornerRadius: 24,
            background: {
              type: "linear-gradient",
              colors: [palette.plateHi, palette.ground],
              start: { x: 0, y: 0 },
              end: { x: 0, y: 1 },
            },
            borderColor: palette.hairline,
          }}
        >
          <View layout={{ padding: 24 }}>
            <View layout={{ marginBottom: 16 }}>
              <AppText fontWeight="semibold" fontSize={20} lineHeight={28} color={palette.inkBright}>
                {"Something went wrong"}
              </AppText>
              <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 4 }}>
                {"An unexpected error occurred"}
              </AppText>
            </View>

            <View
              layout={{ borderWidth: 1, padding: 12, overflow: "hidden" }}
              style={{ background: palette.groundHi, borderColor: palette.verdigrisDeep, cornerRadius: 16 }}
            >
              <ScrollView layout={{ maxHeight: 240 }}>
                <ScrollViewContent>
                  <AppText fontSize={12} lineHeight={16} color={palette.ember}>
                    {errorString}
                  </AppText>
                </ScrollViewContent>
              </ScrollView>
            </View>

            <View layout={{ marginTop: 24, gap: 12 }}>
              <SilverButton label="Close" variant="primary" onPress={onClose} full />
              <SilverButton label="Copy" variant="secondary" onPress={handleCopy} full />
            </View>
          </View>
        </View>
      </View>
    </View>
  );
};
