import { useEffect, useRef } from "react";
import { AnimationCurve, Text, View, type ViewRef } from "nitro-ui-renderer";
import { duration, haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { Plate } from "../silver/plate";
import { SilverButton } from "../silver/silver-button";

interface ConfirmDeleteModalProps {
  visible: boolean;
  title: string;
  description: string;
  onCancel: () => void;
  onConfirm: () => void;
  isLoading?: boolean;
}

/**
 * Centered confirm overlay (backdrop + Plate), following the in-screen
 * overlay precedent instead of RN Modal: renders nothing when not visible and
 * must be mounted in a full-screen container, after the content it covers.
 * The scrim is not tappable (matching mobile); Android system Back is not
 * intercepted, unlike the old Modal onRequestClose.
 */
export function ConfirmDeleteModal({
  visible,
  title,
  description,
  onCancel,
  onConfirm,
  isLoading = false,
}: ConfirmDeleteModalProps) {
  const cardRef = useRef<ViewRef>(null);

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
    >
      <View ref={cardRef} layout={{ width: "100%" }}>
        <Plate padded={false} radius={24}>
          <View layout={{ padding: 24 }}>
            <Text fontSize={20} lineHeight={28} fontWeight="semibold" color={palette.inkBright} layout={{ marginBottom: 8 }}>
              {title}
            </Text>
            <Text fontSize={14} lineHeight={20} color={palette.inkSoft}>
              {description}
            </Text>

            <View layout={{ marginTop: 24, gap: 12 }}>
              <SilverButton
                label={isLoading ? "Deleting..." : "Delete"}
                variant="danger"
                onPress={onConfirm}
                disabled={isLoading}
                full
              />
              <SilverButton label="Cancel" variant="secondary" onPress={onCancel} disabled={isLoading} full />
            </View>
          </View>
        </Plate>
      </View>
    </View>
  );
}
