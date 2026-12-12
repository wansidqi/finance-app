import { SilverButton } from "@/components/silver/silver-button";
import { haptic } from "@/constants/motion";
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
        <SilverButton label="Continue with Google" onPress={onGoogle} loading={busy} disabled={busy} full />
      </View>
      {error ? (
        <Text className="mt-3 font-sans text-[14px] leading-5 text-ember" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
