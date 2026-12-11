import { Plate } from "@/components/silver/plate";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { getServerUrl } from "@/local/data-source";
import { useEffect, useState } from "react";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SignInForm } from "./sign-in-form";

/**
 * Covers the app while no one is signed in: the app is server-first always,
 * so every screen needs a session. This phone's own (mirror) data is not
 * affected by signing in.
 */
export function ServerSignInGate() {
  const insets = useSafeAreaInsets();
  const [url, setUrl] = useState<string | null>(null);
  const [resetHint, setResetHint] = useState(false);

  useEffect(() => {
    getServerUrl().then(setUrl).catch(() => {});
  }, []);

  return (
    <View
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: palette.ground }}
      accessibilityViewIsModal
    >
      <KeyboardAwareScrollView
        contentContainerStyle={{
          paddingHorizontal: CONTENT_INSET,
          paddingTop: insets.top + 32,
          paddingBottom: insets.bottom + 40,
        }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        <Text className="font-sans-semibold text-[24px] leading-8 text-ink-bright" accessibilityRole="header">
          Data server
        </Text>
        <Text className="mt-2 font-sans text-[15px] leading-6 text-ink-soft">
          Your data comes from the data server{url ? ` (${url.replace(/^https?:\/\//, "")})` : ""}. Sign in to see
          it. This phone&apos;s own data is not affected.
        </Text>

        <Plate className="mt-6">
          <SignInForm onSignedIn={(viaCode) => setResetHint(viaCode)} />
        </Plate>

        {resetHint ? (
          <Text className="mt-3 font-sans text-[13px] leading-5 text-ink-soft">
            Signed in with a code. To set a new password, go to Backup &amp; restore, Data server account, within 15
            minutes.
          </Text>
        ) : null}
      </KeyboardAwareScrollView>
    </View>
  );
}
