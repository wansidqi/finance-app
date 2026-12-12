import { haptic } from "@/constants/motion";
import { GoogleSigninButton } from "@react-native-google-signin/google-signin";
import { signInWithGoogle } from "@/services/server-auth";
import { useState } from "react";
import { Text, View } from "react-native";

/**
 * Sign in to the data server with Google. Calls onSignedIn once a session is stored.
 */
export function SignInForm({ onSignedIn }: { onSignedIn?: () => void }) {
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
    <View>
      <Text className="font-sans-semibold text-[15px] leading-5 text-ink">Sign in</Text>
      <View className="mt-4">
        {/* Google's own button (white, multicolor G, official wording) rather
            than a themed substitute — brand guidelines and instant recognition. */}
        <GoogleSigninButton
          size={GoogleSigninButton.Size.Wide}
          color={GoogleSigninButton.Color.Light}
          onPress={onGoogle}
          disabled={busy}
          style={{ width: "100%", opacity: busy ? 0.6 : 1 }}
        />
      </View>
      {error ? (
        <Text className="mt-3 font-sans text-[14px] leading-5 text-ember" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
