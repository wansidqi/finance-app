import { Plate } from "@/components/silver/plate";
import { categoryLabel, TRANSACTION_TYPE_LABELS } from "@/components/transactions/category";
import { duration, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { INFLOW_TRANSACTION_TYPES } from "@/interface/transaction";
import { FREQUENCY_WORDS, formatDue, missedCount, type Repeat } from "@/local/recurring-service";
import { useDueRepeats, useRecordRepeat, useRepeats, useSkipRepeat, useStopRepeat } from "@/services/recurring";
import { useLinkableAccounts } from "@/services/transaction-capture";
import { useMemo, useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, FadeOut, useReducedMotion } from "react-native-reanimated";
import { RepeatSheet } from "./repeat-sheet";

/** "Salary", and below it what it is and where it goes: "Income · Maybank Savings". */
function useDescribe() {
  const { data: lines = [] } = useLinkableAccounts();
  const names = useMemo(() => new Map(lines.map((l) => [l.allocation_id, l.account_name])), [lines]);
  return (r: Repeat) => {
    const name = (id: number | null) => (id != null ? (names.get(id) ?? "No account") : "No account");
    const kind = r.category ? categoryLabel(r.type, r.category) : TRANSACTION_TYPE_LABELS[r.type];
    const where = r.type === "transfer" ? `${name(r.allocation_id)} → ${name(r.to_allocation_id)}` : name(r.allocation_id);
    return {
      title: r.description || TRANSACTION_TYPE_LABELS[r.type],
      detail: r.type === "transfer" ? where : `${kind} · ${where}`,
      sign: r.type === "transfer" ? "" : INFLOW_TRANSACTION_TYPES.includes(r.type) ? "+" : "−",
    };
  };
}

/**
 * Repeats that have come due, each waiting for one tap: Record puts it in
 * the ledger on its due date (or takes over the bank alert already captured
 * for it), Skip moves it to the next one. A daily or weekly repeat that was
 * missed for a while says how many are waiting and can skip them all.
 * Nothing shows when none is due.
 */
export function DueRepeats({ className = "" }: { className?: string }) {
  const { data: due = [] } = useDueRepeats();
  const describe = useDescribe();
  const { formatRM } = useFormatRM();
  const reduced = useReducedMotion();
  const { mutateAsync: record } = useRecordRepeat();
  const { mutateAsync: skip } = useSkipRepeat();
  const [busy, setBusy] = useState<number | null>(null);

  if (due.length === 0) return null;

  const act = async (id: number, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
      haptic.success();
    } catch {
      haptic.error();
    } finally {
      setBusy(null);
    }
  };

  return (
    <View className={className}>
      <View className="mb-2 flex-row items-baseline justify-between">
        <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Due</Text>
        <Text className="font-sans text-[13px] leading-5 text-ink-soft">Repeats waiting for you</Text>
      </View>
      <Plate>
        {due.map((r, i) => {
          const d = describe(r);
          const waiting = missedCount(r);
          const unit = FREQUENCY_WORDS[r.frequency].unit;
          return (
            <Animated.View
              key={`${r.id}-${r.next_due}`}
              entering={reduced ? undefined : FadeIn.duration(duration.base)}
              exiting={reduced ? undefined : FadeOut.duration(duration.fast)}
              className="py-2.5"
              style={i < due.length - 1 ? { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } : undefined}
            >
              <View className="flex-row items-start">
                <View className="flex-1 pr-4">
                  <Text className="font-sans-semibold text-[15px] leading-5 text-ink" numberOfLines={1}>
                    {d.title}
                  </Text>
                  <Text className="mt-0.5 font-sans text-[13px] leading-5 text-ink-soft" numberOfLines={1}>
                    {d.detail} · due {formatDue(r.next_due)}
                  </Text>
                </View>
                <Text className="font-sans-semibold text-[15px] leading-5 text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                  {d.sign}
                  {formatRM(r.amount, { decimals: true })}
                </Text>
              </View>
              <View className="mt-2 flex-row items-center gap-2">
                {busy === r.id ? (
                  <View className="min-h-11 justify-center px-2">
                    <ActivityIndicator color={palette.verdigrisLt} />
                  </View>
                ) : (
                  <>
                    <TouchableOpacity
                      activeOpacity={PRESSED_OPACITY}
                      onPress={() => act(r.id, () => record(r.id))}
                      accessibilityRole="button"
                      accessibilityLabel={`Record ${d.title}`}
                      className="min-h-11 justify-center rounded-full px-4"
                      style={{ backgroundColor: palette.verdigris }}
                    >
                      <Text className="font-sans-semibold text-[14px] leading-5" style={{ color: palette.inkBright }}>
                        Record
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      activeOpacity={PRESSED_OPACITY}
                      onPress={() => act(r.id, () => skip({ id: r.id }))}
                      accessibilityRole="button"
                      accessibilityLabel={`Skip ${d.title} this ${unit}`}
                      className="min-h-11 justify-center px-3"
                    >
                      <Text className="font-sans-semibold text-[14px] leading-5 text-ink-soft">Skip this {unit}</Text>
                    </TouchableOpacity>
                    {waiting > 1 && (
                      <TouchableOpacity
                        activeOpacity={PRESSED_OPACITY}
                        onPress={() => act(r.id, () => skip({ id: r.id, all: true }))}
                        accessibilityRole="button"
                        accessibilityLabel={`Skip all ${waiting} waiting for ${d.title}`}
                        className="min-h-11 justify-center px-2"
                      >
                        <Text className="font-sans-semibold text-[14px] leading-5 text-ink-soft">Skip all {waiting}</Text>
                      </TouchableOpacity>
                    )}
                  </>
                )}
              </View>
            </Animated.View>
          );
        })}
      </Plate>
    </View>
  );
}

/**
 * Every running repeat with its next date, and a way to stop each. `bare`
 * leaves out its heading (a switch above names it) and says so when there
 * are none, instead of showing nothing.
 */
export function RepeatList({ className = "", bare = false }: { className?: string; bare?: boolean }) {
  const { data: repeats = [] } = useRepeats();
  const describe = useDescribe();
  const { formatRM } = useFormatRM();
  const { mutateAsync: stop } = useStopRepeat();
  const [confirming, setConfirming] = useState<number | null>(null);
  const [editing, setEditing] = useState<Repeat | null>(null);

  if (repeats.length === 0) {
    if (!bare) return null;
    return (
      <Plate>
        <Text className="font-sans text-[14px] leading-5 text-ink-soft">
          Nothing repeats yet. Turn on Repeat when you add a transaction, for salary, a transfer, a subscription
          or a daily habit.
        </Text>
      </Plate>
    );
  }

  return (
    <View className={className}>
      {!bare && (
        <View className="mb-2 flex-row items-baseline justify-between">
          <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Repeating</Text>
          <Text className="font-sans text-[13px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
            {repeats.length}
          </Text>
        </View>
      )}
      <Plate>
        {repeats.map((r, i) => {
          const d = describe(r);
          const asking = confirming === r.id;
          return (
            <View
              key={r.id}
              className="min-h-11 flex-row items-center py-2"
              style={i < repeats.length - 1 ? { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } : undefined}
            >
              <View className="flex-1 pr-3">
                <Text className="font-sans-semibold text-[15px] leading-5 text-ink" numberOfLines={1}>
                  {d.title} · {d.sign}
                  {formatRM(r.amount, { decimals: true })}
                </Text>
                <Text className="mt-0.5 font-sans text-[13px] leading-5 text-ink-soft" numberOfLines={2}>
                  {FREQUENCY_WORDS[r.frequency].label} · next {formatDue(r.next_due)} · {d.detail}
                </Text>
              </View>
              <TouchableOpacity
                activeOpacity={PRESSED_OPACITY}
                onPress={() => setEditing(r)}
                accessibilityRole="button"
                accessibilityLabel={`Edit repeating ${d.title}`}
                className="min-h-11 justify-center pl-3"
              >
                <Text className="font-sans-semibold text-[14px] leading-5 text-ink-soft">Edit</Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={PRESSED_OPACITY}
                onPress={async () => {
                  if (!asking) return setConfirming(r.id);
                  setConfirming(null);
                  await stop(r.id);
                  haptic.success();
                }}
                accessibilityRole="button"
                accessibilityLabel={asking ? `Confirm stop repeating ${d.title}` : `Stop repeating ${d.title}`}
                className="min-h-11 justify-center pl-3"
              >
                <Text className="font-sans-semibold text-[14px] leading-5" style={{ color: asking ? palette.ember : palette.inkSoft }}>
                  {asking ? "Tap to stop" : "Stop"}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </Plate>
      <RepeatSheet visible={editing != null} repeat={editing} onClose={() => setEditing(null)} />
    </View>
  );
}
