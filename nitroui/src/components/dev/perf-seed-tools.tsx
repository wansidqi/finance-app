import { useEffect, useState } from "react";
import { View } from "nitro-ui-renderer";
import { useQueryClient } from "@tanstack/react-query";
import { AppText } from "../silver/app-text";
import { DevToolRow } from "./dev-tools";
import {
  countSeededTransactions,
  deleteSeededTransactions,
  SEED_PERF_COUNT,
  seedPerfTransactions,
} from "../../local/dev-seed-transactions";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";

// Dev-only perf tools: seed ~1,500 synthetic past transactions (unlinked, so
// balances don't move) to stress-test list scrolling, then delete exactly
// those rows again. Rows stay open during the run so progress is visible.

type Busy = "seed" | "delete" | null;

export function PerfSeedTools() {
  const queryClient = useQueryClient();
  const [seededCount, setSeededCount] = useState<number | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshCount = () => {
    countSeededTransactions()
      .then(setSeededCount)
      .catch(() => setSeededCount(null));
  };

  useEffect(refreshCount, []);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["transactions"] });
  };

  const runSeed = async () => {
    if (busy) return;
    setError(null);
    setArmed(false);
    setBusy("seed");
    setProgress({ done: 0, total: SEED_PERF_COUNT });
    try {
      await seedPerfTransactions(SEED_PERF_COUNT, (done, total) => setProgress({ done, total }));
      haptic.success();
      invalidate();
      refreshCount();
    } catch (err) {
      haptic.error();
      setError(err instanceof Error ? err.message : "Seeding failed");
      refreshCount();
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const runDelete = async () => {
    if (busy) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setError(null);
    setArmed(false);
    setBusy("delete");
    setProgress({ done: 0, total: seededCount ?? 0 });
    try {
      await deleteSeededTransactions((done, total) => setProgress({ done, total }));
      haptic.success();
      invalidate();
      refreshCount();
    } catch (err) {
      haptic.error();
      setError(err instanceof Error ? err.message : "Deleting seeded transactions failed");
      refreshCount();
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const seedLabel =
    busy === "seed" && progress ? `Seeding ${progress.done}/${progress.total}…` : `Seed ${SEED_PERF_COUNT.toLocaleString("en-MY")} past transactions`;
  const seedDescription =
    busy === "seed"
      ? "Adding synthetic unlinked transactions over the past ~2 years"
      : seededCount != null && seededCount > 0
        ? `${seededCount.toLocaleString("en-MY")} seeded transactions currently in the list`
        : "Synthetic unlinked transactions over the past ~2 years, for scroll testing";

  const deleteLabel =
    busy === "delete" && progress
      ? `Deleting ${progress.done}/${progress.total}…`
      : armed
        ? `Tap again to delete ${seededCount?.toLocaleString("en-MY") ?? ""} seeded transactions`
        : "Delete seeded transactions";
  const deleteDescription = armed
    ? "Removes only the synthetic [seed-perf] transactions"
    : seededCount == null
      ? "Counting seeded transactions…"
      : seededCount === 0
        ? "No seeded transactions found"
        : `Removes the ${seededCount.toLocaleString("en-MY")} synthetic transactions`;

  return (
    <View>
      <DevToolRow
        icon="flask-outline"
        label={seedLabel}
        description={seedDescription}
        onPress={() => void runSeed()}
        disabled={busy != null}
        keepOpen
      />
      <DevToolRow
        icon="trash-outline"
        label={deleteLabel}
        description={deleteDescription}
        onPress={() => void runDelete()}
        disabled={busy != null || seededCount === 0}
        destructive
        keepOpen
      />
      {error ? (
        <AppText fontSize={13} lineHeight={18} color={palette.ember} layout={{ marginTop: 8 }}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}
