import { useEffect, useRef } from "react";
import { AnimationCurve, ScrollView, ScrollViewContent, View, useSafeAreaInsets, type ViewRef } from "nitro-ui-renderer";
import { HeroCard } from "@/components/silver/hero-card";
import { Veins } from "@/components/silver/veins";
import { duration } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { SignInForm } from "./sign-in-form";

/**
 * Covers the app while no one is signed in: the app is server-first always,
 * so every screen needs a session. This phone's own (mirror) data is not
 * affected by signing in.
 *
 * Pixel-exact port of mobile's gate composition: ground-lift gradient over
 * the top 440px, the kintsugi vein field turned up to strength 1.5 (past
 * the homepage's 0.7-1.0 — deliberate in mobile, kept despite the earlier
 * audit flag), then one centred column holding the HeroCard (its own
 * nested veins) with the sign-in form inside. Mobile's gate has NO
 * explainer copy — heading, button and error only — and neither does this
 * port (the earlier NitroUI plan's explainer text is dropped to match
 * shipped mobile). The fade-in reuses the renderer's view animator
 * (duration.slow, easeOut) in place of Reanimated; keyboard avoidance is
 * the safe-area/content padding below (the form is a single button).
 * Rendered by App.tsx as an overlay sibling above the navigator when
 * `shouldShowSignInGate(signedIn)` is true.
 */
export function ServerSignInGate() {
  const insets = useSafeAreaInsets();
  const fadeRef = useRef<ViewRef>(null);

  // One quiet moment, borrowed from the splash vocabulary: the block
  // simply fades in from transparent.
  useEffect(() => {
    const view = fadeRef.current;
    if (!view) return;
    view.opacity = 0;
    view
      .animate(duration.slow / 1000, AnimationCurve.EaseOut, () => {
        view.opacity = 1;
      })
      .startAnimation();
  }, []);

  return (
    <View
      layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      style={{ background: palette.ground }}
    >
      <View
        isUserInteractionEnabled={false}
        layout={{ position: "absolute", top: 0, left: 0, right: 0, height: 440 }}
        style={{
          background: {
            type: "linear-gradient",
            colors: [palette.groundHi, palette.ground],
            start: { x: 0, y: 0 },
            end: { x: 0, y: 1 },
          },
        }}
      />
      <Veins strength={1.5} />
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent
          layout={{
            flexGrow: 1,
            justifyContent: "center",
            paddingHorizontal: CONTENT_INSET,
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + 24,
          }}
        >
          <View ref={fadeRef}>
            {/* The homepage feature card: rich teal gradient with its own gold
                veins, so the sign-in sits inside the vein field. */}
            <HeroCard>
              <SignInForm centered />
            </HeroCard>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
