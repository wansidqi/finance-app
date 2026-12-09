// TEMPORARY dev-only button that bulk-inserts sample data. Renders nothing in release builds.
import { DevToolRow } from "@/components/dev/dev-tools";
import { haptic } from "@/constants/motion";
import { seedAll } from "@/local/dev-seed";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "react-native";

/** One global seed: adds sample accounts and liabilities/commitments together. */
export function SeedButton() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  if (!__DEV__) return null;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { assets, liabilities } = await seedAll();
      await queryClient.invalidateQueries();
      haptic.success();
      Alert.alert("Seeded", `Added ${assets} accounts and ${liabilities} liabilities/commitments.`);
    } catch (err: any) {
      haptic.error();
      Alert.alert("Seed failed", err?.message ?? "Unknown error");
    } finally {
      setBusy(false);
    }
  };

  const confirm = () =>
    Alert.alert("Seed sample data?", "Adds sample accounts, liabilities and commitments to this device's database (dev only).", [
      { text: "Cancel", style: "cancel" },
      { text: "Seed", onPress: run },
    ]);

  return (
    <DevToolRow
      icon="flask-outline"
      label="Seed sample data"
      description="Add sample accounts, liabilities and commitments"
      onPress={confirm}
      disabled={busy}
    />
  );
}
