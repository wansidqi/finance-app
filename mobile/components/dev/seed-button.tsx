// TEMPORARY dev-only button that bulk-inserts sample data. Renders nothing in release builds.
import { IconButton } from "@/components/silver/icon-button";
import { haptic } from "@/constants/motion";
import { seedAssets, seedLiabilities } from "@/local/dev-seed";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "react-native";

export function SeedButton({ kind }: { kind: "assets" | "liabilities" }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  if (!__DEV__) return null;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const n = kind === "assets" ? await seedAssets() : await seedLiabilities();
      await queryClient.invalidateQueries();
      haptic.success();
      Alert.alert("Seeded", `Added ${n} ${kind}.`);
    } catch (err: any) {
      haptic.error();
      Alert.alert("Seed failed", err?.message ?? "Unknown error");
    } finally {
      setBusy(false);
    }
  };

  const confirm = () =>
    Alert.alert(`Seed ${kind}?`, "Adds sample entries to this device's database (dev only).", [
      { text: "Cancel", style: "cancel" },
      { text: "Seed", onPress: run },
    ]);

  return <IconButton icon="flask-outline" label={`Seed sample ${kind}`} onPress={confirm} />;
}
