// TEMPORARY dev-only button that bulk-inserts sample data. Renders nothing in release builds.
import { View } from "nitro-ui-renderer";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AppText } from "@/components/silver/app-text";
import { DevToolRow } from "@/components/dev/dev-tools";
import { haptic } from "@/constants/motion";
import { seedAll } from "@/local/dev-seed";
import { palette } from "@/constants/palette";

/** One global seed: adds sample accounts and liabilities/commitments together. */
export function SeedButton() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!__DEV__) return null;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const { assets, liabilities } = await seedAll();
      await queryClient.invalidateQueries();
      haptic.success();
      setResult(`Added ${assets} accounts and ${liabilities} liabilities/commitments.`);
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Unknown error");
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };

  return (
    <View>
      <DevToolRow
        icon="flask-outline"
        label={busy ? "Seeding…" : armed ? "Tap again to seed sample data" : "Seed sample data"}
        description="Add sample accounts, liabilities and commitments"
        onPress={() => {
          if (!armed) {
            setArmed(true);
            return;
          }
          void run();
        }}
        disabled={busy}
        keepOpen
      />
      {result ? (
        <AppText fontSize={12} lineHeight={16} color={palette.verdigrisLt} layout={{ marginTop: 4 }}>
          {result}
        </AppText>
      ) : null}
      {error ? (
        <AppText fontSize={12} lineHeight={16} color={palette.ember} layout={{ marginTop: 4 }}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}
