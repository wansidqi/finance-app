import { useState } from "react";
import { Text, View } from "nitro-ui-renderer";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { signInWithGoogle } from "@/services/server-auth";

/**
 * Sign in to the data server with Google. Calls onSignedIn once a session is stored.
 * `centered` for the full-screen gate (the button holds its natural width in
 * the card); the Backup cell keeps the full-width row.
 *
 * Port note: simplified for NitroUI — mobile's custom white Google button
 * (multicolor G via react-native-svg, ActivityIndicator spinner) becomes a
 * full-width SilverButton; the renderer has no SVG paths-in-button or
 * spinner primitive in that slot (`SilverButton` `loading` dims + ellipsizes
 * the label instead). The flow is unchanged: `signInWithGoogle()` from
 * services/server-auth.ts (backed by @/platform/google-signin), which stores
 * the session via local/server-session.ts and notifies listeners.
 */
export function SignInForm({
  onSignedIn,
  centered,
}: {
  onSignedIn?: () => void;
  centered?: boolean;
}) {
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
    <View layout={centered ? { alignItems: "center" } : undefined}>
      <Text color={palette.ink} fontSize={15} lineHeight={20} fontWeight="semibold" textAlign={centered ? "center" : undefined}>
        Sign in
      </Text>
      <View layout={{ marginTop: 16, width: "100%", maxWidth: centered ? 312 : undefined }}>
        <SilverButton
          label={busy ? "Signing in…" : "Sign in with Google"}
          variant="secondary"
          onPress={onGoogle}
          loading={busy}
          disabled={busy}
          full
          accessibilityLabel={busy ? "Signing in with Google" : "Sign in with Google"}
        />
      </View>
      {error ? (
        <Text
          color={palette.ember}
          fontSize={14}
          lineHeight={20}
          layout={{ marginTop: 12 }}
          textAlign={centered ? "center" : undefined}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}
