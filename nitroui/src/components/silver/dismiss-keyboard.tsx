import { useMemo, type ReactNode } from "react";
import { Keyboard, TapGestureRecognizer, View, type StyleProps, type ViewProps } from "nitro-ui-renderer";

/**
 * Tapping empty space inside hides the keyboard. Inputs and buttons inside keep
 * their own touches (they are separate native views above this container);
 * scrolling still works. Used by sheets and screens so every form behaves the same.
 *
 * Port note: RN Pressable+Keyboard.dismiss becomes a TapGestureRecognizer on
 * the container calling the renderer Keyboard.dismiss(). `style` is the
 * renderer style prop; `layout` is additive.
 */
export function DismissKeyboard({
  children,
  style,
  layout,
}: {
  children: ReactNode;
  style?: StyleProps;
  layout?: ViewProps["layout"];
}) {
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      void Keyboard.dismiss().catch(() => {});
    };
    return recognizer;
  }, []);

  return (
    <View layout={layout} style={style} gestureRecognizers={[tap]}>
      {children}
    </View>
  );
}
