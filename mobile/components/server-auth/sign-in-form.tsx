import { haptic } from "@/constants/motion";
import { signInWithGoogle } from "@/services/server-auth";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

/**
 * The multicolor "G" at Google's official paths and colors, drawn at 20dp.
 * The mark itself is left untouched — the button around it is what is themed.
 */
function GoogleG() {
  return (
    <Svg width={20} height={20} viewBox="0 0 48 48">
      <Path
        fill="#FFC107"
        d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"
      />
      <Path
        fill="#FF3D00"
        d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"
      />
      <Path
        fill="#4CAF50"
        d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.222 0-9.618-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"
      />
      <Path
        fill="#1976D2"
        d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"
      />
    </Svg>
  );
}

/**
 * Sign in to the data server with Google. Calls onSignedIn once a session is stored.
 * `centered` for the full-screen gate (the button holds its natural width in
 * the card); the Backup cell keeps the full-width row.
 *
 * The button, not the stock native one: Google's official light-button spec
 * (white ground, #DADCE0 edge, charcoal label, untouched multicolor G,
 * official wording) carried in this app's geometry — the same 52px height
 * and 16px radius as the silver buttons, with a soft lifted shadow, a real
 * pressed state, and a spinner in the G's slot while signing in, instead of
 * a flat 4dp-cornered slab that only dimmed.
 */
function GoogleSignInButton({
  busy,
  centered,
  onPress,
}: {
  busy: boolean;
  centered?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? "Signing in with Google" : "Sign in with Google"}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      android_ripple={{ color: "#E8EAED" }}
      style={({ pressed }) => ({
        width: "100%",
        maxWidth: centered ? 312 : undefined,
        alignSelf: centered ? "center" : undefined,
        backgroundColor: pressed && !busy ? "#F1F3F4" : "#FFFFFF",
        borderWidth: 1,
        borderColor: "#DADCE0",
        opacity: busy ? 0.85 : 1,
        transform: [{ scale: pressed && !busy ? 0.98 : 1 }],
        shadowColor: "#000",
        shadowOpacity: 0.28,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 6 },
        elevation: 6,
      })}
      className="min-h-[52px] flex-row items-center justify-center gap-3 rounded-2xl px-5"
    >
      {/* Fixed 20dp slot: the spinner takes the G's place without the label jumping. */}
      <View style={{ width: 20, height: 20, alignItems: "center", justifyContent: "center" }}>
        {busy ? <ActivityIndicator size="small" color="#5F6368" /> : <GoogleG />}
      </View>
      <Text
        className="font-sans-semibold text-[15px] leading-5"
        style={{ color: "#1F1F1F" }}
        maxFontSizeMultiplier={1.3}
      >
        {busy ? "Signing in…" : "Sign in with Google"}
      </Text>
    </Pressable>
  );
}

export function SignInForm({ onSignedIn, centered }: { onSignedIn?: () => void; centered?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onGoogle = async () => {
    if (busy) return;
    haptic.select();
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
      <View className="mt-4 w-full">
        <GoogleSignInButton busy={busy} centered={centered} onPress={onGoogle} />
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
