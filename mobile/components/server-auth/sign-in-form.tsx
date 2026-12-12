import { haptic } from "@/constants/motion";
import { GoogleSigninButton } from "@react-native-google-signin/google-signin";
import { signInWithGoogle } from "@/services/server-auth";
import { useState } from "react";
import { Text, View } from "react-native";

/**
 * Sign in to the data server with Google. Calls onSignedIn once a session is stored.
 * `centered` for the full-screen gate (official wide button at its natural
 * width, centered in the card); the Backup cell keeps the full-width row.
 */
export function SignInForm({ onSignedIn, centered }: { onSignedIn?: () => void; centered?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
      haptic.success();
      onSignedIn?.();
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={centered ? { alignItems: "center" } : undefined}>
      <Text className="font-sans-semibold text-[15px] leading-5 text-ink">Sign in</Text>
      <View className="mt-4">
        {/* Google's own wide button (white, multicolor G, official wording)
            rather than a themed substitute. Centered gate keeps its natural
            312dp width; the Backup row stretches it full-width. */}
        <GoogleSigninButton
          size={GoogleSigninButton.Size.Wide}
          color={GoogleSigninButton.Color.Light}
          onPress={onGoogle}
          disabled={busy}
          accessibilityLabel="Sign in with Google"
          accessibilityState={{ disabled: busy }}
          style={centered ? { opacity: busy ? 0.6 : 1 } : { width: "100%", opacity: busy ? 0.6 : 1 }}
        />
      </View>
      {error ? (
        <Text
          className={`mt-3 font-sans text-[14px] leading-5 text-ember${centered ? " text-center" : ""}`}
          accessibilityRole="alert"
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}
