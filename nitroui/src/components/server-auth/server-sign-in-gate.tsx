import { View } from "nitro-ui-renderer";
import { HeroCard } from "@/components/silver/hero-card";
import { Veins } from "@/components/silver/veins";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { SignInForm } from "./sign-in-form";

/**
 * Covers the app while no one is signed in: the app is server-first always,
 * so every screen needs a session. This phone's own (mirror) data is not
 * affected by signing in.
 *
 * Port note: simplified for NitroUI — mobile's LinearGradient ground lift,
 * KeyboardAwareScrollView, safe-area insets and reanimated fade-in become a
 * plain absolute View over `palette.ground`, the ported `Veins` field and
 * the ported `HeroCard` (which carries its own veins/border). Content is
 * centered with flex; no keyboard avoidance (the form is a single button).
 * Rendered by App.tsx as an overlay sibling above the navigator when
 * `shouldShowSignInGate(signedIn)` is true.
 */
export function ServerSignInGate() {
  return (
    <View
      layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      style={{ background: palette.ground }}
    >
      <Veins strength={1.5} />
      <View
        layout={{
          flex: 1,
          justifyContent: "center",
          paddingHorizontal: CONTENT_INSET,
          paddingTop: 24,
          paddingBottom: 24,
        }}
      >
        <HeroCard>
          <SignInForm centered />
        </HeroCard>
      </View>
    </View>
  );
}
