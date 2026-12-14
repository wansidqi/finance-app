import { useEffect, useMemo, useRef } from "react";
import { AnimationCurve, TapGestureRecognizer, View, type ViewRef } from "nitro-ui-renderer";
import { duration, haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { AppText } from "../silver/app-text";
import { useBackInterceptor } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";

interface ConfirmDeleteModalProps {
  visible: boolean;
  title: string;
  description: string;
  onCancel: () => void;
  onConfirm: () => void;
  isLoading?: boolean;
  /** Confirm button label (default "Delete"); loading appends "…". */
  confirmLabel?: string;
  /** Cancel button label (default "Cancel"). */
  cancelLabel?: string;
}

/**
 * Centered confirm overlay (backdrop + dialog plate), following the in-screen
 * overlay precedent instead of RN Modal: renders nothing when not visible and
 * must be mounted in a full-screen container, after the content it covers.
 * The scrim swallows taps without dismissing (matching mobile; the swallow
 * recognizer exists because plain views consume no touches in this
 * renderer). Android system Back cancels
 * via the back-interceptor registry in `sheet-host` (mobile's Modal
 * `onRequestClose={onCancel}`, unconditional even while loading), but only
 * once the hosting screen forwards `onAndroidBackPress` to
 * `consumeBackInterceptor`.
 *
 * Pixel port of mobile/components/modal/confirm-delete-modal.tsx: scrim
 * padding 24, plate radius 24 with the plateHi → ground gradient and a 1px
 * hairline border, inner padding 24, title 20/28 semibold with marginBottom
 * 8, description 14/20 ink-soft, actions marginTop 24 with a 12 gap
 * (danger confirm over secondary cancel, both full width).
 */
export function ConfirmDeleteModal({
  visible,
  title,
  description,
  onCancel,
  onConfirm,
  isLoading = false,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
}: ConfirmDeleteModalProps) {
  const cardRef = useRef<ViewRef>(null);

  // Swallow taps on the backdrop: plain views consume no touches in this
  // renderer, so without a recognizer taps fall through to the screen
  // behind. The tap itself does nothing (mobile's scrim doesn't dismiss).
  const swallowTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {};
    return recognizer;
  }, []);

  useBackInterceptor(visible, onCancel);

  useEffect(() => {
    if (visible) haptic.select();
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

  if (!visible) return null;

  return (
    <View
      layout={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: "center",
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
            <AppText fontWeight="semibold" fontSize={20} lineHeight={28} color={palette.inkBright} layout={{ marginBottom: 8 }}>
              {title}
            </AppText>
            <AppText fontSize={14} lineHeight={20} color={palette.inkSoft}>
              {description}
            </AppText>

            <View layout={{ marginTop: 24, gap: 12 }}>
              <SilverButton
                label={isLoading ? `${confirmLabel}…` : confirmLabel}
                variant="danger"
                onPress={onConfirm}
                disabled={isLoading}
                full
              />
              <SilverButton label={cancelLabel} variant="secondary" onPress={onCancel} disabled={isLoading} full />
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}
